import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, Injector, Signal, computed, inject, signal } from '@angular/core';
import type { DBSchema, IDBPDatabase } from 'idb';
import { openDB } from 'idb';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { OrderType, PaymentInput, SelectedModifier } from '../../models/order.model';
import type { Modifier } from '../models/modifier.model';
import type { Product } from '../models/product.model';
import { parseApiError } from '../utils/api-error';
import { isOffendingLine } from '../utils/offending-lines';
import { LoggerService } from './logger.service';
import { ModifierService } from './modifier.service';
import { NetworkService } from './network.service';
import { generateUUID } from '../utils/uuid';
import { OrderService } from './order.service';
import { ProductService } from './product.service';

/**
 * IndexedDB Schema Interface
 * Defines the database structure with object stores and indexes
 */
interface QueueDB extends DBSchema {
  'order-queue': {
    key: string;
    value: QueuedOrder;
    indexes: {
      'by-status': string;
      'by-created-at': string;
      'by-pos': string;
    };
  };
}

/**
 * Represents a single item in an order
 */
export interface OrderItem {
  productId: string;
  quantity: number;
  note?: string;
  modifiers: Array<{
    modifierId: string;
    quantity: number;
  }>;
}

/**
 * Order payload - the full HTTP request body
 */
export interface OrderPayload {
  items: OrderItem[];
  totalAmount: number;
  currency: string;
  /** Kept in the queued payload so a resend sends them too. */
  payment?: PaymentInput;
  orderType?: OrderType;
  tableLabel?: string;
  customerName?: string;
}

/**
 * Why the API rejected a queued order (non-retryable client error)
 */
export interface QueueRejection {
  /** HTTP status of the rejection; null for orders migrated from out-of-sync */
  httpStatus: number | null;
  code: string;
  params: Record<string, unknown>;
  rejectedAt: string;
}

/** Outcome of moving a rejected order back to the cart */
export type MoveToCartResult = 'moved' | 'cart-not-empty' | 'nothing-to-move' | 'catalog-unavailable';

/**
 * Error codes that mean the order itself is invalid: legacy out-of-sync orders
 * carrying one of them were client-error rejections and are migrated to 'rejected'.
 */
const REJECTION_ERROR_CODES: readonly string[] = [
  'MODIFIER_INACTIVE', 'MODIFIER_NOT_ATTACHED', 'MODIFIER_NOT_FOUND',
  'PRODUCT_NOT_FOUND', 'PRODUCT_INACTIVE', 'POS_NOT_FOUND',
  'CURRENCY_MISMATCH', 'TOTAL_MISMATCH', 'VALIDATION_ERROR', 'INSUFFICIENT_STOCK',
  'PAYMENT_INSUFFICIENT', 'IDEMPOTENCY_KEY_REUSED',
];

/** 4xx statuses that are transient: they keep retrying like network/5xx errors. */
const RETRYABLE_CLIENT_STATUSES: readonly number[] = [408, 429];

/**
 * Queue entry for a single order
 * Persisted in IndexedDB
 */
export interface QueuedOrder {
  id: string;
  orderId: string | null;
  posId: string;
  tenantId: string;
  payload: OrderPayload;
  retryCount: number;
  maxRetries: number;
  status: 'pending' | 'syncing' | 'synced' | 'out-of-sync' | 'rejected';
  createdAt: string;
  lastAttemptAt: string | null;
  error: string | null;
  /** API error code (or SERVER_UNREACHABLE) of the last failed sync; translated at display time */
  errorCode?: string | null;
  errorParams?: Record<string, unknown> | null;
  /** Sent as the Idempotency-Key header on every send of this order; never regenerated */
  idempotencyKey?: string;
  /** Set when the API rejected the order with a client error: it is never retried automatically */
  rejection?: QueueRejection;
  metadata?: {
    orderNumber?: string;
    total?: number;
    itemCount?: number;
  };
}

/**
 * Result from processing the queue
 */
export interface RetryResult {
  total: number;
  successful: number;
  failed: number;
  errors: Array<{ queueId: string; error: string }>;
}

/**
 * OrderQueueService
 * Manages a persistent queue of orders using IndexedDB
 * Implements retry logic with exponential backoff
 * Tracks retry counts and order sync status
 *
 * Usage:
 * ```typescript
 * constructor(private queueService: OrderQueueService) {}
 *
 * // Enqueue an order
 * const queueId = await this.queueService.enqueue(payload, posId, tenantId);
 *
 * // Process all pending orders
 * const result = await this.queueService.processQueue();
 *
 * // Watch queue state
 * queueCount = this.queueService.pendingCount;
 * ```
 */
@Injectable({
  providedIn: 'root',
})
export class OrderQueueService {
  private httpClient = inject(HttpClient);
  private networkService = inject(NetworkService);
  // Resolved lazily: the offline interceptor injects this service, and the catalog
  // services depend on HttpClient (and so on the interceptors).
  private injector = inject(Injector);
  private readonly log = inject(LoggerService).scope('order-queue');

  private readonly API_URL = `${environment.apiUrl}/api`;
  private readonly DB_NAME = 'cartaya-pos-queue';
  private readonly DB_VERSION = 1;
  private readonly STORE_NAME = 'order-queue';
  private readonly MAX_RETRIES = 10;

  private db: IDBPDatabase<QueueDB> | null = null;

  // Writable signal for queued orders (internal state)
  private readonly _queuedOrders = signal<QueuedOrder[]>([]);

  // Public readonly signals for reactive updates
  readonly queuedOrders = this._queuedOrders.asReadonly();

  // Computed signals for derived state
  readonly pendingCount: Signal<number> = computed(() =>
    this._queuedOrders().filter(
      (o) => o.status === 'pending' || o.status === 'syncing'
    ).length
  );

  readonly outOfSyncCount: Signal<number> = computed(() =>
    this._queuedOrders().filter((o) => o.status === 'out-of-sync').length
  );

  readonly totalQueueSize: Signal<number> = computed(() =>
    this._queuedOrders().length
  );

  constructor() {
    this.initializeDatabase();
  }

  /**
   * Initialize IndexedDB database
   * Creates schema with indexes for querying
   */
  private async initializeDatabase(): Promise<void> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.db = await openDB<QueueDB>(this.DB_NAME, this.DB_VERSION, {
        upgrade(db: any) {
          // Create object store if it doesn't exist
          if (!db.objectStoreNames.contains('order-queue')) {
            const store = db.createObjectStore('order-queue', { keyPath: 'id' });

            // Create indexes for efficient querying
            store.createIndex('by-status', 'status');
            store.createIndex('by-created-at', 'createdAt');
            store.createIndex('by-pos', 'posId');
          }
        },
      });

      // Load initial queue state from IndexedDB
      await this.loadQueue();
    } catch (error) {
      this.log.error('Failed to initialize IndexedDB', error);
      throw new Error('Queue storage initialization failed');
    }
  }

  /**
   * Load queue from IndexedDB into signal state
   * Called during service initialization
   */
  private async loadQueue(): Promise<void> {
    if (!this.db) return;

    try {
      const stored = await this.db.getAll(this.STORE_NAME);
      const orders = await this.migrateLegacyRejections(stored);
      this._queuedOrders.set(orders);
      this.log.trace('Queue loaded', { count: orders.length });
    } catch (error) {
      this.log.error('Failed to load queue from IndexedDB', error);
    }
  }

  /**
   * Turns out-of-sync orders whose last error was an order-invalid API code
   * into 'rejected' (the HTTP status of legacy entries was not stored) and persists them.
   */
  private async migrateLegacyRejections(orders: QueuedOrder[]): Promise<QueuedOrder[]> {
    if (!this.db) return orders;

    const migrated: QueuedOrder[] = [];
    for (const order of orders) {
      if (
        order.status === 'out-of-sync' &&
        order.errorCode &&
        REJECTION_ERROR_CODES.includes(order.errorCode)
      ) {
        const rejected: QueuedOrder = {
          ...order,
          status: 'rejected',
          rejection: {
            httpStatus: null,
            code: order.errorCode,
            params: order.errorParams ?? {},
            rejectedAt: order.lastAttemptAt ?? new Date().toISOString(),
          },
        };
        await this.db.put(this.STORE_NAME, rejected);
        migrated.push(rejected);
      } else {
        migrated.push(order);
      }
    }
    return migrated;
  }

  /**
   * Enqueue a new order
   * Adds order to IndexedDB and updates signal state
   *
   * @param payload Order payload from failed HTTP request
   * @param posId Point of Sale ID
   * @param tenantId Tenant ID
   * @param metadata Optional metadata for display
   * @param idempotencyKey Key the first (failed) send used; made here when absent
   * @returns Queue entry ID
   */
  async enqueue(
    payload: OrderPayload,
    posId: string,
    tenantId: string,
    metadata?: { orderNumber?: string; total?: number; itemCount?: number },
    idempotencyKey?: string
  ): Promise<string> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    const queueEntry: QueuedOrder = {
      id: this.generateId(),
      orderId: null,
      posId,
      tenantId,
      payload,
      idempotencyKey: idempotencyKey ?? generateUUID(),
      retryCount: 0,
      maxRetries: this.MAX_RETRIES,
      status: 'pending',
      createdAt: new Date().toISOString(),
      lastAttemptAt: null,
      error: null,
      metadata,
    };

    try {
      // Save to IndexedDB
      await this.db.add(this.STORE_NAME, queueEntry);

      // Update signal state
      this._queuedOrders.set([...this._queuedOrders(), queueEntry]);

      this.log.trace('Order queued', { queueId: queueEntry.id });
      return queueEntry.id;
    } catch (error) {
      this.log.error('Failed to enqueue order', error);
      throw error;
    }
  }

  /**
   * Process the entire queue
   * Attempts to sync all pending/syncing/out-of-sync orders
   *
   * @returns RetryResult with summary of retry attempts
   */
  async processQueue(): Promise<RetryResult> {
    if (!this.networkService.getIsOnline()) {
      this.log.trace('Cannot process queue: offline');
      return { total: 0, successful: 0, failed: 0, errors: [] };
    }

    // Rejected orders are never re-sent: the API already refused them
    const pendingOrders = this._queuedOrders().filter(
      (o) => o.status === 'pending' || o.status === 'syncing' || o.status === 'out-of-sync'
    );

    const result: RetryResult = {
      total: pendingOrders.length,
      successful: 0,
      failed: 0,
      errors: [],
    };

    for (const order of pendingOrders) {
      try {
        const success = await this.retryOne(order.id);
        if (success) {
          result.successful++;
        } else {
          result.failed++;
        }
      } catch (error) {
        result.failed++;
        result.errors.push({
          queueId: order.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return result;
  }

  /**
   * Retry a single queued order
   * Attempts to POST order to backend
   * Implements retry logic with exponential backoff on failure
   *
   * @param queueId Queue entry ID
   * @returns True if successful, false otherwise
   */
  async retryOne(queueId: string): Promise<boolean> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    let order = this._queuedOrders().find((o) => o.id === queueId);
    if (!order) {
      throw new Error(`Queue entry not found: ${queueId}`);
    }

    // Entries queued before keys existed get one now; it is stored, so later sends reuse it
    if (!order.idempotencyKey) {
      await this.updateOrder(queueId, { idempotencyKey: generateUUID() });
      order = this._queuedOrders().find((o) => o.id === queueId) ?? order;
    }
    const headers = new HttpHeaders({ 'Idempotency-Key': order.idempotencyKey as string });

    // Update status to syncing
    await this.updateOrderStatus(queueId, 'syncing');

    try {
      // Attempt to POST order to backend
      const url = `${this.API_URL}/tenants/${order.tenantId}/pos/${order.posId}/orders`;
      this.log.trace('Attempting to sync order', { queueId, tenantId: order.tenantId, posId: order.posId });
      const response = await firstValueFrom(
        this.httpClient.post<{ orderId: string }>(url, order.payload, { headers })
      );

      // Success! Remove from queue
      this.log.trace('Order sync response', { queueId, orderId: response?.orderId });
      await this.remove(queueId);
      this.log.trace('Order synced successfully', { queueId });
      return true;
    } catch (error) {
      // Retry failed
      const newRetryCount = order.retryCount + 1;
      // Store the machine-readable code and params, never English text:
      // the queue page translates them for the current language.
      const parsed = parseApiError(error);
      const errorCode = error instanceof HttpErrorResponse && error.status === 0
        ? 'SERVER_UNREACHABLE'
        : parsed.code;
      const errorFields = { error: null, errorCode, errorParams: parsed.params };
      const httpStatus = error instanceof HttpErrorResponse ? error.status : 0;
      
      this.log.error('Order sync failed', error, { queueId, httpStatus });

      // Handle authentication failures (401) - these need user intervention, not retries
      if (httpStatus === 401) {
        this.log.warn('Authentication lost, marking order as out-of-sync', { queueId });
        await this.updateOrder(queueId, {
          status: 'out-of-sync',
          retryCount: newRetryCount,
          lastAttemptAt: new Date().toISOString(),
          error: null,
          errorCode: 'SESSION_EXPIRED',
          errorParams: null,
        });
        return false;
      }

      // Any other 4xx means the API refused the order itself: retrying cannot help
      if (httpStatus >= 400 && httpStatus < 500 && !RETRYABLE_CLIENT_STATUSES.includes(httpStatus)) {
        const now = new Date().toISOString();
        await this.updateOrder(queueId, {
          status: 'rejected',
          lastAttemptAt: now,
          ...errorFields,
          rejection: { httpStatus, code: parsed.code, params: parsed.params, rejectedAt: now },
        });
        this.log.warn('Order rejected by the API', { queueId, httpStatus, code: parsed.code });
        return false;
      }

      if (newRetryCount >= order.maxRetries) {
        // Max retries reached - mark as out-of-sync
        await this.updateOrder(queueId, {
          status: 'out-of-sync',
          retryCount: newRetryCount,
          lastAttemptAt: new Date().toISOString(),
          ...errorFields,
        });
        this.log.warn('Order out of sync after max attempts', { queueId, attempts: newRetryCount });
      } else {
        // Update retry count and error, keep as pending
        await this.updateOrder(queueId, {
          status: 'pending',
          retryCount: newRetryCount,
          lastAttemptAt: new Date().toISOString(),
          ...errorFields,
        });

        // Schedule next retry with exponential backoff
        this.scheduleRetry(queueId, newRetryCount);
      }

      this.log.error('Order retry failed', error, { queueId, retryCount: newRetryCount, maxRetries: order.maxRetries });
      return false;
    }
  }

  /**
   * Schedule next retry with exponential backoff
   * Calculates delay based on retry count: 1s, 2s, 4s, 8s, 16s (capped)
   *
   * @param queueId Queue entry ID
   * @param retryCount Current retry count
   */
  private scheduleRetry(queueId: string, retryCount: number): void {
    // Exponential backoff: 1s, 2s, 4s, 8s, 16s (capped)
    const baseDelay = 1000; // 1 second
    const maxDelay = 16000; // 16 seconds
    const delay = Math.min(baseDelay * Math.pow(2, retryCount - 1), maxDelay);

    this.log.trace('Scheduling retry', { queueId, delay });

    setTimeout(() => {
      this.retryOne(queueId).catch((err) => {
        this.log.error('Scheduled retry failed', err, { queueId });
      });
    }, delay);
  }

  /**
   * Manually retry all queued orders (including out-of-sync and stuck syncing)
   * Resets retry counts for out-of-sync orders and processes queue
   *
   * @returns RetryResult with summary of retry attempts
   */
  async retryAll(): Promise<RetryResult> {
    // Reset retry counts for out-of-sync orders and unstick syncing orders
    const ordersToReset = this._queuedOrders().filter(
      (o) => o.status === 'out-of-sync' || o.status === 'syncing'
    );
    for (const order of ordersToReset) {
      await this.updateOrder(order.id, {
        status: 'pending',
        retryCount: 0,
        error: null,
        errorCode: null,
        errorParams: null,
      });
    }

    return this.processQueue();
  }

  /**
   * Moves a rejected order back to the cart so the cashier can fix and resubmit it.
   * Lines the rejection points at, and lines whose product or modifier is no longer
   * in the current catalog, are dropped. The queue entry is removed on success.
   * Nothing changes unless the result is 'moved'.
   */
  async moveRejectedOrderToCart(queueId: string): Promise<MoveToCartResult> {
    const order = this.getQueueEntry(queueId);
    if (!order) {
      throw new Error(`Queue entry not found: ${queueId}`);
    }
    if (order.status !== 'rejected' || !order.rejection) {
      throw new Error(`Queue entry is not rejected: ${queueId}`);
    }

    const orderService = this.injector.get(OrderService);
    // On a cold start the persisted cart may not be loaded yet
    await orderService.ready();
    if (orderService.hasItems()) {
      return 'cart-not-empty';
    }

    const { code, params } = order.rejection;
    const lines = order.payload.items.filter((item) => !isOffendingLine(code, params, item));

    const rebuilt = await this.rebuildLines(order, lines);
    if (!rebuilt) {
      return 'catalog-unavailable';
    }
    if (rebuilt.length === 0) {
      return 'nothing-to-move';
    }

    // The cart may have been filled while the catalog was loading
    if (orderService.hasItems()) {
      return 'cart-not-empty';
    }

    for (const line of rebuilt) {
      orderService.addConfiguredProduct(line.product, line.modifiers, line.quantity, line.note);
    }
    await this.remove(queueId);
    return 'moved';
  }

  /**
   * Resolves payload lines against the current catalog (names and prices).
   * Returns null when the catalog could not be loaded; lines are only dropped
   * when it loaded and the product or a modifier is genuinely absent.
   */
  private async rebuildLines(
    order: QueuedOrder,
    lines: OrderItem[]
  ): Promise<Array<{ product: Product; modifiers: SelectedModifier[]; quantity: number; note?: string }> | null> {
    if (lines.length === 0) return [];

    const productService = this.injector.get(ProductService);
    const modifierService = this.injector.get(ModifierService);

    try {
      const products = await firstValueFrom(productService.fetchProductsWithPrices(order.tenantId));
      if (products.length === 0) {
        // fetchProducts swallows errors into an empty list: cannot tell "no catalog" from "failed"
        return null;
      }

      const modifiersByProduct = new Map<string, Modifier[]>();
      const rebuilt: Array<{ product: Product; modifiers: SelectedModifier[]; quantity: number; note?: string }> = [];

      for (const line of lines) {
        const product = products.find((p) => p.id === line.productId);
        if (!product) continue;

        let selected: SelectedModifier[] = [];
        if (line.modifiers.length > 0) {
          if (!modifiersByProduct.has(line.productId)) {
            modifiersByProduct.set(
              line.productId,
              await firstValueFrom(
                modifierService.fetchProductModifiersOrThrow(order.tenantId, line.productId, order.posId)
              )
            );
          }
          const catalog = modifiersByProduct.get(line.productId) ?? [];
          const resolved = line.modifiers.map((m) => {
            const modifier = catalog.find((c) => c.id === m.modifierId);
            return modifier
              ? {
                  modifierId: modifier.id,
                  name: modifier.name,
                  priceDelta: modifier.priceDelta,
                  quantity: m.quantity,
                  includedQuantity: modifier.includedQuantity ?? 0,
                }
              : null;
          });
          if (resolved.some((m) => m === null)) continue;
          selected = resolved as SelectedModifier[];
        }
        rebuilt.push({ product, modifiers: selected, quantity: line.quantity, note: line.note });
      }
      return rebuilt;
    } catch (error) {
      this.log.error('Failed to load the catalog to rebuild a rejected order', error, { queueId: order.id });
      return null;
    }
  }

  /**
   * Remove an order from the queue
   * Deletes from IndexedDB and updates signal state
   *
   * @param queueId Queue entry ID
   */
  async remove(queueId: string): Promise<void> {
    if (!this.db) return;

    try {
      await this.db.delete(this.STORE_NAME, queueId);

      // Update signal state
      this._queuedOrders.set(this._queuedOrders().filter((o) => o.id !== queueId));
    } catch (error) {
      this.log.error('Failed to remove from queue', error, { queueId });
      throw error;
    }
  }

  /**
   * Update order status in queue
   * Internal helper for updating a single field
   *
   * @param queueId Queue entry ID
   * @param status New status
   */
  private async updateOrderStatus(
    queueId: string,
    status: QueuedOrder['status']
  ): Promise<void> {
    await this.updateOrder(queueId, { status });
  }

  /**
   * Update order fields in queue
   * Merges partial updates with existing order data
   *
   * @param queueId Queue entry ID
   * @param updates Partial order updates
   */
  private async updateOrder(
    queueId: string,
    updates: Partial<QueuedOrder>
  ): Promise<void> {
    if (!this.db) return;

    const order = await this.db.get(this.STORE_NAME, queueId);
    if (!order) {
      throw new Error(`Queue entry not found: ${queueId}`);
    }

    const updatedOrder = { ...order, ...updates };
    await this.db.put(this.STORE_NAME, updatedOrder);

    // Update signal state
    this._queuedOrders.set(
      this._queuedOrders().map((o) => (o.id === queueId ? updatedOrder : o))
    );
  }

  /**
   * Get queue entry by ID
   *
   * @param queueId Queue entry ID
   * @returns Queue entry or undefined if not found
   */
  getQueueEntry(queueId: string): QueuedOrder | undefined {
    return this._queuedOrders().find((o) => o.id === queueId);
  }

  /**
   * Clear entire queue
   * Removes all entries from IndexedDB and resets signal state
   */
  async clearQueue(): Promise<void> {
    if (!this.db) return;

    try {
      await this.db.clear(this.STORE_NAME);
      this._queuedOrders.set([]);
      this.log.trace('Queue cleared');
    } catch (error) {
      this.log.error('Failed to clear queue', error);
      throw error;
    }
  }

  /**
   * Generate unique ID for queue entries
   * Uses timestamp and random string for uniqueness
   *
   * @returns Unique queue entry ID
   */
  private generateId(): string {
    return `queue-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}
