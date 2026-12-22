import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  OrderDetails,
  OrderItem,
  OrderType,
  PaymentInput,
  SelectedModifier,
  SubmitOrderResponse
} from '../../models/order.model';
import { Product } from '../models/product.model';
import { SettingsService } from './settings.service';
import { StockService } from './stock.service';
import { StorageService } from './storage.service';
import { LoggerService } from './logger.service';
import { generateUUID } from '../utils/uuid';

/**
 * Stored order state in local storage
 */
interface StoredOrderState {
  items: OrderItem[];
  currency: string;
  timestamp: number;
}

/** Maximum quantity of a single cart line. */
export const MAX_LINE_QUANTITY = 99;

/** API limits for the free-text fields. */
export const MAX_NOTE_LENGTH = 140;
export const MAX_TABLE_LABEL_LENGTH = 20;
export const MAX_CUSTOMER_NAME_LENGTH = 60;

const DEFAULT_ORDER_DETAILS: OrderDetails = {
  orderType: 'take_away',
  tableLabel: '',
  customerName: '',
};

/**
 * Key identifying a cart line configuration (product + modifiers).
 * Lines with the same key are merged into one line with a higher quantity.
 */
function lineKey(productId: string, modifiers: SelectedModifier[]): string {
  const mods = modifiers
    .map((m) => `${m.modifierId}:${m.quantity}`)
    .sort()
    .join('|');
  return `${productId}#${mods}`;
}

/**
 * OrderService
 * Manages order state and operations using Angular Signals
 * Responsible for adding/removing/updating items, calculating totals,
 * persisting to local storage, and submitting orders via API
 */
@Injectable({
  providedIn: 'root',
})
export class OrderService {
  private httpClient = inject(HttpClient);
  private storageService = inject(StorageService);
  private settingsService = inject(SettingsService);
  private stockService = inject(StockService);
  private readonly log = inject(LoggerService).scope('order');

  private readonly API_URL = `${environment.apiUrl}/api`;
  private readonly STORAGE_KEY = 'currentOrder';
  /** Idempotency key of the order being sent, with the request it was made for. */
  private idempotency: { key: string; fingerprint: string } | null = null;

  // ===== Writable Signals =====

  /**
   * Current items in the order
   */
  readonly orderItems = signal<OrderItem[]>([]);

  /**
   * Order currency - derived from tenant settings
   * Falls back to 'USD' if tenant currency is not available
   */
  readonly currency = computed(() => {
    return this.settingsService.getCurrentCurrency();
  });

  /**
   * Loading state during order submission
   */
  readonly isSubmitting = signal<boolean>(false);

  private readonly _orderDetails = signal<OrderDetails>({ ...DEFAULT_ORDER_DETAILS });

  /** Order-level details: type (default take away), table (dine in only) and customer. */
  readonly orderDetails = this._orderDetails.asReadonly();

  // ===== Computed Signals =====

  /**
   * Computed total of all items in the order
   * Formula: Σ(item.subtotal) for all items
   */
  readonly orderTotal = computed(() => {
    return this.orderItems().reduce(
      (sum, item) => sum + (item.subtotal ?? 0),
      0
    );
  });

  /**
   * Computed total number of items in order
   */
  readonly itemCount = computed(() => {
    return this.orderItems().length;
  });

  /**
   * Computed flag indicating if order has any items
   */
  readonly hasItems = computed(() => {
    return this.orderItems().length > 0;
  });

  private isInitialized = false;
  private markReady!: () => void;
  private readonly readyPromise = new Promise<void>((resolve) => {
    this.markReady = resolve;
  });

  /**
   * Resolves once the persisted cart has been loaded (or loading failed / found nothing),
   * so callers can trust hasItems() right after a cold start.
   */
  ready(): Promise<void> {
    return this.readyPromise;
  }

  constructor() {
    // Defer storage loading to allow StorageService to initialize first
    // This is called automatically after app initialization
    setTimeout(() => {
      if (!this.isInitialized) {
        this.loadOrderFromStorage();
        this.isInitialized = true;
      }
    }, 0);
  }

  /** Total units of a product across all cart lines. */
  quantityInCart(productId: string): number {
    return this.orderItems()
      .filter((item) => item.productId === productId)
      .reduce((sum, item) => sum + item.quantity, 0);
  }

  /**
   * Units of a product that can still be added given its stock and what is
   * already in the cart. Infinity when the product's stock is not tracked.
   */
  remainingStock(productId: string): number {
    const available = this.stockService.available(productId);
    return available === null ? Infinity : Math.max(0, available - this.quantityInCart(productId));
  }

  /**
   * Adds a configured product with selected modifiers to the current order
   * @param product The base product being ordered
   * @param modifiers Array of selected modifiers with quantities
   * @param quantity Units of the line to add (defaults to 1)
   * @param note Optional kitchen note for a new line (max 140 characters)
   */
  addConfiguredProduct(product: Product, modifiers: SelectedModifier[], quantity = 1, note?: string): void {
    // Validate product
    if (!product.id || !product.name || product.defaultPrice?.amount === undefined) {
      this.log.error('Invalid product: missing required fields', undefined, {
        productId: product.id,
        hasName: !!product.name,
        hasPrice: product.defaultPrice?.amount !== undefined,
      });
      return;
    }

    const basePrice = product.defaultPrice.amount;

    // Merge with an identical line (same product + same modifiers)
    const key = lineKey(product.id, modifiers);
    const existing = this.orderItems().find(
      (item) => lineKey(item.productId, item.modifiers) === key
    );
    if (existing?.id) {
      this.setItemQuantity(existing.id, existing.quantity + quantity);
      return;
    }

    const lineQuantity = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(quantity)));
    const subtotal = this.calculateSubtotal(basePrice, modifiers) * lineQuantity;

    const orderItem: OrderItem = {
      id: generateUUID(),
      productId: product.id,
      productName: product.name,
      basePrice,
      quantity: lineQuantity,
      modifiers,
      subtotal,
      ...(note?.trim() ? { note: note.trim().slice(0, MAX_NOTE_LENGTH) } : {}),
    };

    // Update signal by appending new item
    this.orderItems.set([...this.orderItems(), orderItem]);

    // Persist to storage
    this.saveOrderToStorage();
  }

  /**
   * Sets the quantity of a cart line (clamped to 1..MAX_LINE_QUANTITY)
   * and recalculates its line subtotal.
   */
  setItemQuantity(itemId: string, quantity: number): void {
    const clamped = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(quantity)));
    const updated = this.orderItems().map((item) =>
      item.id === itemId
        ? {
            ...item,
            quantity: clamped,
            subtotal: this.calculateSubtotal(item.basePrice ?? 0, item.modifiers) * clamped,
          }
        : item
    );
    this.orderItems.set(updated);
    this.saveOrderToStorage();
  }

  /** Sets (or clears, when blank) the kitchen note of a cart line; capped at 140 characters. */
  setItemNote(itemId: string, note: string): void {
    const text = note.trim().slice(0, MAX_NOTE_LENGTH);
    const updated = this.orderItems().map((item) => {
      if (item.id !== itemId) return item;
      const updatedItem: OrderItem = { ...item, note: text };
      if (!text) delete updatedItem.note;
      return updatedItem;
    });
    this.orderItems.set(updated);
    this.saveOrderToStorage();
  }

  /** Chooses dine in / take away. Switching to take away drops the table label. */
  setOrderType(orderType: OrderType): void {
    this._orderDetails.update((d) => ({
      ...d,
      orderType,
      tableLabel: orderType === 'dine_in' ? d.tableLabel : '',
    }));
  }

  setTableLabel(tableLabel: string): void {
    this._orderDetails.update((d) => ({ ...d, tableLabel: tableLabel.slice(0, MAX_TABLE_LABEL_LENGTH) }));
  }

  setCustomerName(customerName: string): void {
    this._orderDetails.update((d) => ({ ...d, customerName: customerName.slice(0, MAX_CUSTOMER_NAME_LENGTH) }));
  }

  /**
   * Re-applies current catalog prices to the cart lines (after a price
   * change was detected) and recalculates their subtotals.
   * Lines whose product has no current price are left untouched.
   */
  repriceItems(products: Product[]): void {
    const prices = new Map(products.map((p) => [p.id, p.defaultPrice?.amount]));
    const updated = this.orderItems().map((item) => {
      const amount = prices.get(item.productId);
      if (amount === undefined || amount === item.basePrice) return item;
      return {
        ...item,
        basePrice: amount,
        subtotal: this.calculateSubtotal(amount, item.modifiers) * item.quantity,
      };
    });
    this.orderItems.set(updated);
    this.saveOrderToStorage();
  }

  /**
   * Removes an item from the current order by its ID
   * @param itemId The ID of the item to remove
   */
  removeItem(itemId: string): void {
    const filtered = this.orderItems().filter((item) => item.id !== itemId);
    this.orderItems.set(filtered);

    // Clear storage if order is empty
    if (filtered.length === 0) {
      this.removeOrderFromStorage();
    } else {
      this.saveOrderToStorage();
    }
  }

  /**
   * Updates the modifiers for an existing order item
   * @param itemId The ID of the item to update
   * @param modifiers The new modifiers to apply
   */
  updateItemModifiers(itemId: string, modifiers: SelectedModifier[]): void {
    const items = this.orderItems();
    const itemIndex = items.findIndex((item) => item.id === itemId);

    if (itemIndex === -1) {
      this.log.error('Order item not found', undefined, { itemId });
      return;
    }

    const item = items[itemIndex];
    const unitSubtotal = this.calculateSubtotal(item.basePrice ?? 0, modifiers);

    // If the edited line now matches another line, merge them
    const key = lineKey(item.productId, modifiers);
    const duplicate = items.find(
      (other, index) => index !== itemIndex && lineKey(other.productId, other.modifiers) === key
    );

    let updatedItems: OrderItem[];
    if (duplicate) {
      const mergedQuantity = Math.min(MAX_LINE_QUANTITY, duplicate.quantity + item.quantity);
      updatedItems = items
        .filter((other) => other.id !== item.id)
        .map((other) =>
          other.id === duplicate.id
            ? { ...other, quantity: mergedQuantity, subtotal: unitSubtotal * mergedQuantity }
            : other
        );
    } else {
      updatedItems = items.map((other) =>
        other.id === item.id
          ? { ...other, modifiers, subtotal: unitSubtotal * other.quantity }
          : other
      );
    }

    this.orderItems.set(updatedItems);
    this.saveOrderToStorage();
  }

  /**
   * Clears all items from the current order
   */
  clearOrder(): void {
    this.orderItems.set([]);
    this._orderDetails.set({ ...DEFAULT_ORDER_DETAILS });
    this.idempotency = null;
    this.removeOrderFromStorage();
  }

  /**
   * Submits the current order to the backend API
   * @param posId Current point of sale ID
   * @param tenantId Current tenant ID
   * @returns Observable with the order submission response
   */
  submitOrder(
    posId: string,
    tenantId: string,
    payment?: PaymentInput
  ): Observable<SubmitOrderResponse> {
    this.isSubmitting.set(true);

    const details = this._orderDetails();
    const tableLabel = details.orderType === 'dine_in' ? details.tableLabel.trim() : '';
    const customerName = details.customerName.trim();

    // Construct API payload
    const payload = {
      items: this.orderItems().map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        ...(item.note?.trim() ? { note: item.note.trim() } : {}),
        // quantity 0 = removed default ingredient (the cart only tracks it for removable defaults)
        modifiers: item.modifiers.map((m) => ({
          modifierId: m.modifierId,
          quantity: m.quantity,
        })),
      })),
      totalAmount: this.orderTotal(),
      currency: this.currency(),
      orderType: details.orderType,
      ...(tableLabel ? { tableLabel } : {}),
      ...(customerName ? { customerName } : {}),
      ...(payment ? { payment } : {}),
    };

    const url = `${this.API_URL}/tenants/${tenantId}/pos/${posId}/orders`;

    // One key per order: a retry of the same cart reuses it, an edited cart gets a new one
    // (the api answers 409 when a key comes back with a different body).
    const fingerprint = `${posId}|${tenantId}|${JSON.stringify(payload)}`;
    if (this.idempotency?.fingerprint !== fingerprint) {
      this.idempotency = { key: generateUUID(), fingerprint };
    }
    const headers = new HttpHeaders({ 'Idempotency-Key': this.idempotency.key });

    return this.httpClient.post<SubmitOrderResponse>(url, payload, { headers }).pipe(
      tap(() => {
        // On success, clear order and reload the PoS stock the sale just used
        this.clearOrder();
        this.stockService.fetchStock(tenantId, posId).subscribe();
      }),
      catchError((error) => {
        this.log.error('Order submission failed', error);
        throw error;
      }),
      finalize(() => {
        // Always set submitting to false
        this.isSubmitting.set(false);
      })
    );
  }

  // ===== Private Helper Methods =====

  /**
   * Calculates the subtotal for an order item with includedQuantity support
   * 
   * Formula: subtotal = basePrice + Σ(charge for each modifier)
   * 
   * For each modifier:
   *   billableQuantity = max(0, selectedQuantity - includedQuantity)
   *   charge = billableQuantity × priceDelta
   * 
   * The includedQuantity field allows for "bundled" quantities where customers
   * only pay for quantities exceeding the included amount. This is useful for
   * promotions like "first 2 sauces free, $0.50 each after".
   * 
   * @param basePrice - The base price of the product (without modifiers)
   * @param modifiers - Array of selected modifiers with quantities
   *   Each modifier contains:
   *   - quantity: Number of items selected by user
   *   - includedQuantity: Number of items included in base price (defaults to 0 if undefined)
   *   - priceDelta: Price per unit of this modifier
   * @returns The calculated subtotal including all modifiers
   * 
   * @example
   * // Product: Burger ($10.00)
   * // Modifier: Extra Cheese (+$1.00, includedQuantity=2, selected=3)
   * const subtotal = calculateSubtotal(10.00, [{
   *   modifierId: 'mod-1',
   *   name: 'Extra Cheese',
   *   priceDelta: 1.00,
   *   quantity: 3,
   *   includedQuantity: 2  // First 2 included in base price
   * }]);
   * 
   * // Calculation:
   * // billableQuantity = max(0, 3 - 2) = 1
   * // charge = $1.00 × 1 = $1.00
   * // subtotal = $10.00 + $1.00 = $11.00
   * 
   * @example
   * // Edge case: selectedQuantity <= includedQuantity
   * const subtotal = calculateSubtotal(10.00, [{
   *   quantity: 2,
   *   includedQuantity: 2,
   *   priceDelta: 1.00
   * }]);
   * // billableQuantity = max(0, 2 - 2) = 0 → NO CHARGE
   * // subtotal = $10.00 (all included in base price)
   */
  private calculateSubtotal(
    basePrice: number,
    modifiers: SelectedModifier[]
  ): number {
    const modifiersTotal = modifiers.reduce((sum, mod) => {
      const includedQuantity = mod.includedQuantity ?? 0;
      const billableQuantity = Math.max(0, mod.quantity - includedQuantity);
      return sum + mod.priceDelta * billableQuantity;
    }, 0);
    return basePrice + modifiersTotal;
  }

  /**
   * Saves the current order state to local storage
   */
  private saveOrderToStorage(): void {
    const state: StoredOrderState = {
      items: this.orderItems(),
      currency: this.currency(),
      timestamp: Date.now(),
    };

    this.storageService
      .set(this.STORAGE_KEY, state)
      .catch((error) => {
        this.log.error('Failed to save order to storage', error);
        // Graceful degradation - don't throw
      });
  }

  /**
   * Loads the order state from local storage
   */
  private loadOrderFromStorage(): void {
    this.storageService
      .get<StoredOrderState>(this.STORAGE_KEY)
      .then((state) => {
        if (state && state.items && state.items.length > 0) {
          this.orderItems.set(state.items);
          // Note: currency is now derived from tenant settings, not from storage
          // The currency stored in state is ignored in favor of current tenant settings
        }
      })
      .catch((error) => {
        this.log.error('Failed to load order from storage', error);
        // Graceful degradation - initialize with empty order
      })
      .finally(() => this.markReady());
  }

  /**
   * Removes the order from local storage
   */
  private removeOrderFromStorage(): void {
    this.storageService
      .remove(this.STORAGE_KEY)
      .catch((error) => {
        this.log.error('Failed to remove order from storage', error);
        // Graceful degradation - don't throw
      });
  }
}
