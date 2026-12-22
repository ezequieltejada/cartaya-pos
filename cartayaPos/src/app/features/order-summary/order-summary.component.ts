import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular';
import {
    IonButton,
    IonIcon,
    IonSpinner,
} from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { add, checkmark, chevronDown, chevronUp, close, pencil, pencilOutline, remove, trash, trashOutline } from 'ionicons/icons';
import { OrderType, PaymentInput, PaymentMethod, SelectedModifier } from '../../models/order.model';
import {
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_TABLE_LABEL_LENGTH,
} from '../../core/services/order.service';
import { changeCents, isTenderSufficient, parseTenderedCents, quickTenderAmountsCents, toCents } from '../../core/utils/payment';
import {
  ReceiptExtras,
  receiptExtrasFor,
  receiptItemNoteLines,
  receiptOrderInfoLines,
  receiptPaymentLines,
} from '../../core/utils/receipt';
import { LoggerService } from '../../core/services/logger.service';
import { MoneyService } from '../../core/services/money.service';
import { MAX_LINE_QUANTITY, OrderService } from '../../core/services/order.service';
import { PosService } from '../../core/services/pos.service';
import { ProductService } from '../../core/services/product.service';
import { StockService } from '../../core/services/stock.service';
import { SettingsService } from '../../core/services/settings.service';
import { TenantService } from '../../core/services/tenant.service';
import { apiErrorKey, parseApiError, translateLoadError, withStockProductName } from '../../core/utils/api-error';
import { isOffendingLine } from '../../core/utils/offending-lines';
import { Printer } from '../../services/printer';
import { OfflineOrderWarningComponent } from '../../shared/components/offline-order-warning/offline-order-warning.component';
import { NetworkService } from '../../core/services/network.service';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { NotificationService } from '../../core/services/notification.service';

/**
 * OrderSummaryComponent
 * Displays the current order and provides actions for order management
 * Responsive: bottom sheet on mobile, side panel on tablet/desktop
 */
@Component({
  selector: 'app-order-summary',
  templateUrl: './order-summary.component.html',
  styleUrls: ['./order-summary.component.scss'],
  standalone: true,
  imports: [
    CommonModule,
    MoneyPipe,
    OfflineOrderWarningComponent,
    TranslateModule,
    IonButton,
    IonIcon,
    IonSpinner,
  ],
})
export class OrderSummaryComponent {
  private readonly log = inject(LoggerService).scope('order-summary');
  private orderService = inject(OrderService);
  private posService = inject(PosService);
  private tenantService = inject(TenantService);
  private productService = inject(ProductService);
  private settingsService = inject(SettingsService);
  private stockService = inject(StockService);
  private moneyService = inject(MoneyService);
  private printer = inject(Printer);
  private router = inject(Router);
  private notifications = inject(NotificationService);
  private alertController = inject(AlertController);
  private translate = inject(TranslateService);
  private network = inject(NetworkService);

  // Expose Math.abs for template use
  Math = Math;

  readonly maxLineQuantity = MAX_LINE_QUANTITY;

  // Reactive data from OrderService (computed signals)
  /** Product the API reported as out of stock; its cart lines are highlighted. */
  readonly stockErrorProductId = signal<string | null>(null);

  readonly orderItems = computed(() => {
    const items = this.orderService.orderItems();
    // DEBUG: Step 4 - Order Summary Display
    items.forEach((item, index) => {
      this.log.trace('Order item to display', {
        index,
        itemId: item.id,
        productName: item.productName,
        basePrice: item.basePrice,
        subtotal: item.subtotal,
        modifiersCount: item.modifiers.length,
      });
    });
    return items;
  });
  readonly orderTotal = computed(() => this.orderService.orderTotal());
  readonly itemCount = computed(() => this.orderService.itemCount());
  readonly hasItems = computed(() => this.orderService.hasItems());
  readonly isSubmitting = computed(() => this.orderService.isSubmitting());

  private isShowingCancelConfirmation = false;

  // ===== Order details (type, table, customer) and per-line notes =====
  readonly orderDetails = computed(() => this.orderService.orderDetails());
  readonly maxNoteLength = MAX_NOTE_LENGTH;
  readonly maxTableLabelLength = MAX_TABLE_LABEL_LENGTH;
  readonly maxCustomerNameLength = MAX_CUSTOMER_NAME_LENGTH;
  /** Line whose note field is open although it has no note yet. */
  readonly editingNoteId = signal<string | null>(null);

  // ===== Complete Order (payment) dialog =====
  readonly paymentOpen = signal(false);
  readonly paymentMethod = signal<PaymentMethod | null>(null);
  readonly tenderedInput = signal('');
  readonly totalCents = computed(() => toCents(this.orderTotal()));
  readonly tenderedCents = computed(() => parseTenderedCents(this.tenderedInput()));
  /** Change to give back for the amount typed so far. */
  readonly changeDueCents = computed(() => changeCents(this.totalCents(), this.tenderedCents() ?? 0));
  readonly quickAmountsCents = computed(() => quickTenderAmountsCents(this.totalCents()));
  /** Confirm needs a method; cash also needs tendered >= total. */
  readonly canConfirmPayment = computed(() => {
    const method = this.paymentMethod();
    if (method === 'card') return true;
    return method === 'cash' && isTenderSufficient(this.totalCents(), this.tenderedCents());
  });
  readonly offlineWarning = computed(() => !this.network.isOnline() || !this.network.apiReachable());

  constructor() {
    addIcons({ pencil, pencilOutline, trash, trashOutline, close, checkmark, chevronUp, chevronDown, add, remove });
  }

  /**
   * Shows an Ionic confirmation alert and resolves to true when the user accepts.
   * (Ionic alerts instead of native dialogs so they can be styled, translated
   * and driven by automated tests.)
   */
  private async confirm(options: {
    header: string;
    message: string;
    confirmText: string;
    cancelText: string;
    destructive?: boolean;
  }): Promise<boolean> {
    const alert = await this.alertController.create({
      header: options.header,
      message: options.message,
      cssClass: 'order-confirm-alert',
      buttons: [
        { text: options.cancelText, role: 'cancel' },
        {
          text: options.confirmText,
          role: options.destructive ? 'destructive' : 'confirm',
        },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'confirm' || role === 'destructive';
  }

  /**
   * Shows cancel order confirmation
   */
  async showCancelConfirmation(): Promise<void> {
    if (this.isShowingCancelConfirmation) return;
    this.isShowingCancelConfirmation = true;

    try {
      const accepted = await this.confirm({
        header: this.translate.instant('ORDER_SUMMARY.CANCEL_CONFIRMATION'),
        message: this.translate.instant('ORDER_SUMMARY.CANCEL_MESSAGE'),
        confirmText: this.translate.instant('COMMON.BUTTONS.YES'),
        cancelText: this.translate.instant('COMMON.BUTTONS.NO'),
        destructive: true,
      });
      if (accepted) {
        await this.cancelOrder();
      }
    } finally {
      this.isShowingCancelConfirmation = false;
    }
  }

  /**
   * Cancels the current order and clears it
   */
  private async cancelOrder(): Promise<void> {
    this.orderService.clearOrder();
    this.showToast('ORDER_SUMMARY.CANCEL_ORDER');
    
    // Navigate back to products page
    await this.router.navigate(['/products']);
  }

  /**
   * Shows order confirmation with an order summary
   */
  showCashConfirmation(): void {
    this.paymentMethod.set(null);
    this.tenderedInput.set('');
    this.paymentOpen.set(true);
  }

  closePayment(): void {
    this.paymentOpen.set(false);
  }

  selectPaymentMethod(method: PaymentMethod): void {
    this.paymentMethod.set(method);
    if (method === 'cash' && this.tenderedInput() === '') {
      this.tenderedInput.set(this.formatCentsInput(this.totalCents()));
    }
  }

  setTenderedInput(value: string): void {
    this.tenderedInput.set(value);
  }

  /** Fills the amount received with a quick button (exact total or a round amount). */
  pickQuickAmount(cents: number): void {
    this.tenderedInput.set(this.formatCentsInput(cents));
  }

  /** Quick amounts as a plain decimal string for the input ("12.5", "20"). */
  private formatCentsInput(cents: number): string {
    return (cents / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  }

  /** Builds the payment sent to the API; null while the dialog is not confirmable. */
  buildPayment(): PaymentInput | null {
    if (!this.canConfirmPayment()) return null;
    if (this.paymentMethod() === 'card') return { method: 'card' };
    return { method: 'cash', amountTenderedCents: this.tenderedCents() as number };
  }

  /** Confirms the dialog: closes it and submits the order with the chosen payment. */
  async confirmPayment(): Promise<void> {
    const payment = this.buildPayment();
    if (!payment) return;
    this.paymentOpen.set(false);
    await this.cashOrder(payment);
  }

  // ===== Order details & notes =====

  setOrderType(orderType: OrderType): void {
    this.orderService.setOrderType(orderType);
  }

  onTableChange(value: string): void {
    this.orderService.setTableLabel(value);
  }

  onCustomerChange(value: string): void {
    this.orderService.setCustomerName(value);
  }

  /** Opens the note field of a line that has no note yet. */
  openNote(itemId: string): void {
    this.editingNoteId.set(itemId);
  }

  onNoteChange(itemId: string, value: string): void {
    this.orderService.setItemNote(itemId, value);
    if (!value.trim()) this.editingNoteId.set(null);
  }

  /**
   * Submits the order and prints receipt
   * Handles three scenarios:
   * 1. No printer selected: notify user and don't attempt to print
   * 2. Printer selected but manually disconnected: notify user and don't attempt to reconnect
   * 3. Printer selected and disconnected for other reasons: attempt to reconnect and print
   */
  private async cashOrder(payment: PaymentInput): Promise<void> {
    const posId = this.posService.getSelectedPos()?.id;
    const tenantId = this.tenantService.getCurrentTenantId();

    if (!posId || !tenantId) {
      this.showToast('ORDER_SUMMARY.SELECT_POS_TENANT');
      return;
    }

    // Web: no Bluetooth printer, the receipt goes to the browser print dialog
    if (this.printer.usesBrowserPrint) {
      this.submitOrderAndPrint(posId, tenantId, payment);
      return;
    }

    // Check if a printer is selected
    if (!this.printer.selectedPrinter) {
      this.showToast('ORDER_SUMMARY.NO_PRINTER_SELECTED');
      // Continue with order submission even without printer
      this.submitOrderWithoutPrinter(posId, tenantId, payment);
      return;
    }

    // Check if user manually disconnected from the printer
    if (this.printer.isUserManuallyDisconnected()) {
      this.showToast('ORDER_SUMMARY.PRINTER_DISCONNECTED');
      // Continue with order submission even without printer
      this.submitOrderWithoutPrinter(posId, tenantId, payment);
      return;
    }

    // Printer is selected and was not manually disconnected
    // Try to print if disconnected (device disconnection), or just print if already connected
    this.submitOrderAndPrint(posId, tenantId, payment);
  }

  /**
   * Submits order without attempting to print
   */
  private submitOrderWithoutPrinter(posId: string, tenantId: string, payment: PaymentInput): void {
    this.orderService.submitOrder(posId, tenantId, payment).subscribe({
      next: async () => {
        try {
          this.showToast('ORDER_SUMMARY.ORDER_COMPLETED_NO_PRINT');
          // Navigate to products page after successful order
          await this.router.navigate(['/products']);
        } catch (error) {
          this.log.error('Error after order submission', error);
          this.showToast('COMMON.ERRORS.GENERIC');
          await this.router.navigate(['/products']);
        }
      },
      error: (error) => {
        void this.handleSubmitError(error);
      },
    });
  }

  /**
   * Submits order and attempts to print receipt
   */
  private submitOrderAndPrint(posId: string, tenantId: string, payment: PaymentInput): void {
    // The cart is cleared on success: snapshot what the receipt needs first
    const extras = receiptExtrasFor(payment, this.orderService.orderDetails(), this.totalCents());
    const itemNotes = new Map(
      this.orderItems().filter((i) => i.note).map((i) => [i.productId, i.note as string])
    );
    this.orderService.submitOrder(posId, tenantId, payment).subscribe({
      next: async (response) => {
        try {
          // Print receipt (will attempt to reconnect if necessary)
          await this.printReceipt(response, extras, itemNotes);
          this.showToast('ORDER_SUMMARY.ORDER_COMPLETED');
          // Navigate to products page after successful order
          await this.router.navigate(['/products']);
        } catch (error) {
          this.log.error('Error printing receipt', error);
          this.showToast('ORDER_SUMMARY.PRINT_FAILED');
          // Navigate to products even if printing failed
          await this.router.navigate(['/products']);
        }
      },
      error: (error) => {
        void this.handleSubmitError(error);
      },
    });
  }

  /**
   * Prints the receipt using PrinterService
   */
  private async printReceipt(
    response: any,
    extras: ReceiptExtras,
    itemNotes: ReadonlyMap<string, string>
  ): Promise<void> {
    // Format receipt content
    const receiptContent = this.formatReceipt(response, extras, itemNotes);

    await this.printer.printReceipt(receiptContent);
  }

  /**
   * Formats order response for receipt printing: items (with their notes),
   * order type/table/customer and the payment (tendered and change for cash).
   */
  formatReceipt(
    response: any,
    extras: ReceiptExtras = {},
    itemNotes: ReadonlyMap<string, string> = new Map()
  ): string {
    let receipt = '';

    const info = receiptOrderInfoLines(extras);
    if (info.length > 0) {
      receipt += `${info.join('\n')}\n\n`;
    }

    if (response.items && response.items.length > 0) {
      response.items.forEach((item: any) => {
        receipt += `${item.name}\n`;
        if (item.appliedModifiers) {
          item.appliedModifiers.forEach((mod: any) => {
            receipt += mod.quantity === 0
              ? ` - ${this.translate.instant('ORDER_SUMMARY.WITHOUT_MODIFIER', { name: mod.name })}\n`
              : ` - ${mod.name}\n`;
          });
        }
        const note = item.note ?? itemNotes.get(item.productId);
        receiptItemNoteLines(note).forEach((line) => {
          receipt += `${line}\n`;
        });
        const formattedAmount = this.moneyService.format(item.lineTotal);
        receipt += `Subtotal ------------ ${formattedAmount}\n\n`;
      });
    }

    const formattedTotal = this.moneyService.format(response.totalAmount);
    receipt += `------  Total: ${formattedTotal} ------\n`;
    receiptPaymentLines(extras.payment, (amount) => this.moneyService.format(amount)).forEach((line) => {
      receipt += `${line}\n`;
    });
    receipt += `Date: ${new Date().toLocaleString()}\n`;

    return receipt;
  }

  /**
   * Navigates to modifiers page to edit an item
   */
  async editItem(itemId: string): Promise<void> {
    const item = this.orderItems().find((i) => i.id === itemId);
    if (!item) return;

    // Navigate to modifiers page with item context
    await this.router.navigate(['/products', item.productId, 'modifiers'], {
      state: {
        itemId: item.id,
        selectedModifiers: item.modifiers,
        isEditing: true,
      },
    });
  }

  /**
   * Removes an item from the order after asking for confirmation
   */
  async removeItem(itemId: string): Promise<void> {
    const item = this.orderItems().find((i) => i.id === itemId);
    if (!item) return;

    const accepted = await this.confirm({
      header: this.translate.instant('ORDER_SUMMARY.REMOVE_ITEM_TITLE'),
      message: this.translate.instant('ORDER_SUMMARY.REMOVE_ITEM_MESSAGE', { name: item.productName }),
      confirmText: this.translate.instant('COMMON.BUTTONS.DELETE'),
      cancelText: this.translate.instant('COMMON.BUTTONS.CANCEL'),
      destructive: true,
    });
    if (!accepted) return;

    this.orderService.removeItem(itemId);
    this.showToast('ORDER_SUMMARY.ITEM_REMOVED');
  }

  /** Whether one more unit of the product fits in its available stock. */
  canIncrease(productId: string): boolean {
    return this.orderService.remainingStock(productId) >= 1;
  }

  /**
   * Changes the quantity of a cart line by the given step (never below 1;
   * removing a line is done with the trash button).
   */
  changeQuantity(itemId: string, step: number): void {
    const item = this.orderItems().find((i) => i.id === itemId);
    if (!item) return;
    this.stockErrorProductId.set(null);
    if (step > 0 && !this.canIncrease(item.productId)) {
      void this.notifications.warning(
        this.translate.instant('PRODUCT_GRID.STOCK_LIMIT', {
          name: item.productName,
          available: this.stockService.available(item.productId) ?? 0,
        })
      );
      return;
    }
    this.orderService.setItemQuantity(itemId, item.quantity + step);
  }

  /**
   * Explains why an order was rejected by the backend, keyed on the API error
   * `code` (translated under API_ERRORS.*), and applies the matching recovery.
   * Rejected orders (4xx) are not network failures and are never queued; the
   * cart is kept so the user can fix it and retry.
   */
  private async handleSubmitError(error: unknown): Promise<void> {
    const { code, params } = parseApiError(error);
    this.log.error('Order submission failed', undefined, { code, params });
    const message =
      code === 'INSUFFICIENT_STOCK'
        ? this.translate.instant(
            apiErrorKey(code),
            withStockProductName(code, params, this.orderItems())
          )
        : translateLoadError(this.translate, error);
    this.stockErrorProductId.set(code === 'INSUFFICIENT_STOCK' ? String(params['productId']) : null);
    if (code === 'INSUFFICIENT_STOCK') this.refreshStock(params);

    const alert = await this.alertController.create({
      header: this.translate.instant('ORDER_SUMMARY.ERRORS.TITLE'),
      message,
      buttons: [{ text: this.translate.instant('COMMON.BUTTONS.OK'), role: 'cancel' }],
    });
    await alert.present();
    await alert.onDidDismiss();

    switch (code) {
      case 'POS_NOT_ASSIGNED':
      case 'POS_NOT_FOUND':
        // The PoS is unusable for this user: forget it and let them pick
        // another one. The cart is kept (it lives in OrderService / storage).
        await this.posService.clearSelection();
        await this.router.navigate(['/pos-selection']);
        break;
      case 'CURRENCY_MISMATCH':
      case 'TOTAL_MISMATCH':
      case 'PRICE_NOT_FOUND':
        this.refreshPrices();
        break;
      case 'PRODUCT_NOT_FOUND':
      case 'PRODUCT_INACTIVE':
      case 'MODIFIER_NOT_FOUND':
      case 'MODIFIER_INACTIVE':
      case 'MODIFIER_NOT_ATTACHED':
        this.removeLinesWhere((item) => isOffendingLine(code, params, item));
        break;
      default:
        break;
    }
  }

  /** Shows the available units the API reported right away, then reloads the PoS stock. */
  private refreshStock(params: Record<string, unknown>): void {
    const available = Number(params['available']);
    if (typeof params['productId'] === 'string' && Number.isFinite(available)) {
      this.stockService.setAvailable(params['productId'], Math.max(0, available));
    }
    const tenantId = this.tenantService.getCurrentTenantId();
    const posId = this.posService.getSelectedPos()?.id;
    if (tenantId && posId) this.stockService.fetchStock(tenantId, posId).subscribe();
  }

  /** Reloads catalog prices and tenant currency after a price/currency rejection. */
  private refreshPrices(): void {
    const tenantId = this.tenantService.getCurrentTenantId();
    if (!tenantId) return;
    this.settingsService.loadTenantSettings(tenantId);
    this.productService.fetchProductsWithPrices(tenantId, true).subscribe({
      next: (products) => this.orderService.repriceItems(products),
      error: (err) => this.log.error('Failed to refresh prices', err),
    });
  }

  /** Removes the cart lines rejected by the backend (ids come from error params). */
  private removeLinesWhere(
    predicate: (item: { productId: string; modifiers?: SelectedModifier[] }) => boolean
  ): void {
    this.orderItems()
      .filter((item) => predicate(item) && item.id)
      .forEach((item) => this.orderService.removeItem(item.id as string));
  }

  /**
   * Shows a toast notification
   */
  private async showToast(messageKey: string): Promise<void> {
    const message = this.translate.instant(messageKey);
    const warnings = [
      'ORDER_SUMMARY.SELECT_POS_TENANT',
      'ORDER_SUMMARY.NO_PRINTER_SELECTED',
      'ORDER_SUMMARY.PRINTER_DISCONNECTED',
      'ORDER_SUMMARY.ORDER_COMPLETED_NO_PRINT',
    ];
    const errors = ['COMMON.ERRORS.GENERIC', 'ORDER_SUMMARY.PRINT_FAILED'];
    if (messageKey === 'ORDER_SUMMARY.ORDER_COMPLETED') {
      await this.notifications.success(message);
    } else if (warnings.includes(messageKey)) {
      await this.notifications.warning(message);
    } else if (errors.includes(messageKey)) {
      await this.notifications.error(message);
    } else {
      await this.notifications.info(message);
    }
  }

  /**
   * Tracks items by their ID for better change detection
   */
  trackByItemId(index: number, item: any): string {
    return item.id;
  }

   /**
     * Calculates the actual billable charge for a modifier
     * 
     * Formula:
     *   billableQuantity = max(0, selectedQuantity - includedQuantity)
     *   charge = billableQuantity × priceDelta
     * 
     * The includedQuantity field allows for "bundled" quantities where customers
     * only pay for quantities exceeding the included amount (e.g., "first 2 sauces free").
     * 
     * @param modifier The modifier with quantity, includedQuantity, and priceDelta
     * @returns The actual billable charge (can be 0 if all units are included)
     */
    calculateModifierCharge(modifier: SelectedModifier): number {
      const includedQuantity = modifier.includedQuantity ?? 0;
      const billableQuantity = Math.max(0, modifier.quantity - includedQuantity);
      return billableQuantity * modifier.priceDelta;
    }

    /**
     * Formats modifier pricing for display
     * 
     * Shows:
     * - "(included)" when the modifier's billableQuantity = 0 (no charge)
     * - "(-$X.XX)" or "(+$X.XX)" with proper currency symbol when there is an actual charge
     * 
     * The priceDelta shown reflects the actual cost after accounting for includedQuantity.
     * This ensures users see accurate pricing info in the order summary.
     * 
     * @param modifier The modifier with quantity, includedQuantity, and priceDelta
     * @returns Formatted string like "(included)", "(+€1.50)", or "(-$0.50)"
     */
    formatModifierPrice(modifier: SelectedModifier): string {
      const charge = this.calculateModifierCharge(modifier);
      const includedQuantity = modifier.includedQuantity ?? 0;

      // Nothing billable and not more than the included amount selected
      if (charge === 0 && (includedQuantity === 0 || modifier.quantity <= includedQuantity)) {
        return `(${this.translate.instant('ORDER_SUMMARY.MODIFIER_INCLUDED')})`;
      }

      const parts: string[] = [];
      if (includedQuantity > 0) {
        parts.push(this.translate.instant('ORDER_SUMMARY.MODIFIER_INCLUDED_COUNT', { count: includedQuantity }));
      }
      if (charge !== 0) {
        parts.push(this.moneyService.format(charge, { signed: true }));
      }
      return `(${parts.join(', ')})`;
    }

    /**
     * Get items with debug logging
     * DEBUG: Step 4 - Order Summary Display
     */
    get displayItems(): any[] {
      const items = this.orderItems();
      items.forEach((item, index) => {
        this.log.trace('Order item to display', {
          index,
          itemId: item.id,
          productName: item.productName,
          basePrice: item.basePrice,
          subtotal: item.subtotal,
          modifiersCount: item.modifiers.length,
        });
      });
      return items;
    }
}
