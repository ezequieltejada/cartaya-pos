import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  AlertController,
  IonButton, IonContent, IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSpinner, LoadingController,
} from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { arrowRedoOutline, chevronDownCircleOutline, cloudOfflineOutline, refreshOutline, syncOutline, trashOutline } from 'ionicons/icons';
import { NetworkService } from '../../core/services/network.service';
import { LoggerService } from '../../core/services/logger.service';
import { OrderQueueService, OrderItem, QueuedOrder } from '../../core/services/order-queue.service';
import { TenantService } from '../../core/services/tenant.service';
import { ModifierService } from '../../core/services/modifier.service';
import { ProductService } from '../../core/services/product.service';
import { SyncCoordinatorService } from '../../core/services/sync-coordinator.service';
import { withStockProductName } from '../../core/utils/api-error';
import { isOffendingLine } from '../../core/utils/offending-lines';
import { shortOrderRef } from '../../core/utils/order-ref';
import { environment } from '../../../environments/environment';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { NotificationService } from '../../core/services/notification.service';

@Component({
  selector: 'app-order-queue',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    IonContent,
    IonButton,
    IonIcon,
    IonSpinner,
    IonRefresher,
    IonRefresherContent,
    PageHeaderComponent,
    MoneyPipe,
  ],
  templateUrl: './order-queue.page.html',
  styleUrls: ['./order-queue.page.scss'],
})
export class OrderQueuePage implements OnInit {
  queueService = inject(OrderQueueService);
  syncCoordinator = inject(SyncCoordinatorService);
  networkService = inject(NetworkService);
  private loadingCtrl = inject(LoadingController);
  private alertCtrl = inject(AlertController);
  private router = inject(Router);
  private productService = inject(ProductService);
  private modifierService = inject(ModifierService);
  private tenantService = inject(TenantService);
  private notifications = inject(NotificationService);
  private translate = inject(TranslateService);
  private readonly log = inject(LoggerService).scope('order-queue');

  readonly shortRef = shortOrderRef;

  /** Translated reason of the last failed sync (from the stored code, not English text). */
  errorText(order: QueuedOrder): string | null {
    if (order.rejection) {
      const { code, params } = order.rejection;
      return this.translate.instant(
        `API_ERRORS.${code}`,
        withStockProductName(code, params, order.payload.items)
      );
    }
    if (order.errorCode === 'SERVER_UNREACHABLE') {
      return this.translate.instant('AUTH.ERRORS.SERVER_UNREACHABLE');
    }
    if (order.errorCode) {
      return this.translate.instant(`API_ERRORS.${order.errorCode}`, order.errorParams ?? {});
    }
    return order.error;
  }

  // Icons
  refreshOutline = refreshOutline;
  syncOutline = syncOutline;
  trashOutline = trashOutline;
  arrowRedoOutline = arrowRedoOutline;

  constructor() {
    addIcons({ arrowRedoOutline, refreshOutline, syncOutline, trashOutline, chevronDownCircleOutline, cloudOfflineOutline });
  }

  /**
   * Pull-to-refresh handler
   */
  async handleRefresh(event: any): Promise<void> {
    if (this.networkService.getIsOnline()) {
      await this.syncCoordinator.syncQueue();
    }
    void this.loadModifierNames();
    event.target.complete();
  }

  /**
   * Retry all queued orders
   */
  async retryAll(): Promise<void> {
    if (!this.networkService.getIsOnline()) {
      this.showToast(this.translate.instant('ORDER_QUEUE.CANNOT_RETRY_OFFLINE'), 'warning');
      return;
    }

    const loading = await this.loadingCtrl.create({
      message: this.translate.instant('ORDER_QUEUE.RETRYING_ALL'),
      spinner: 'crescent',
    });
    await loading.present();

    try {
      const result = await this.queueService.retryAll();
      await loading.dismiss();

      if (result.successful === result.total) {
        this.showToast(
          this.translate.instant('ORDER_QUEUE.ALL_SYNCED', { count: result.successful }),
          'success'
        );
      } else {
        this.showToast(
          this.translate.instant('ORDER_QUEUE.PARTIAL_SYNCED', {
            successful: result.successful,
            total: result.total,
          }),
          result.successful > 0 ? 'warning' : 'danger'
        );
      }
    } catch (error) {
      await loading.dismiss();
      this.showToast(this.translate.instant('ORDER_QUEUE.RETRY_FAILED'), 'danger');
      this.log.error('Retry all failed', error);
    }
  }

  /**
   * Retry single order
   */
  async retryOne(order: QueuedOrder): Promise<void> {
    if (!this.networkService.getIsOnline()) {
      this.showToast(this.translate.instant('ORDER_QUEUE.CANNOT_RETRY_OFFLINE'), 'warning');
      return;
    }

    const loading = await this.loadingCtrl.create({
      message: this.translate.instant('ORDER_QUEUE.RETRYING_ONE'),
      spinner: 'crescent',
    });
    await loading.present();

    try {
      const success = await this.queueService.retryOne(order.id);
      await loading.dismiss();

      if (success) {
        this.showToast(this.translate.instant('ORDER_QUEUE.ORDER_SYNCED'), 'success');
      } else {
        this.showToast(this.translate.instant('ORDER_QUEUE.RETRY_FAILED'), 'danger');
      }
    } catch (error) {
      await loading.dismiss();
      this.showToast(this.translate.instant('ORDER_QUEUE.RETRY_FAILED'), 'danger');
      this.log.error('Retry one failed', error);
    }
  }

  /**
   * Remove order from queue
   */
  async removeOrder(order: QueuedOrder): Promise<void> {
    try {
      await this.queueService.remove(order.id);
      this.showToast(this.translate.instant('ORDER_QUEUE.ORDER_REMOVED'), 'success');
    } catch (error) {
      this.showToast(this.translate.instant('ORDER_QUEUE.REMOVE_FAILED'), 'danger');
      this.log.error('Remove failed', error);
    }
  }

  /** Loads the catalog on a cold start so affected lines show product names. */
  ngOnInit(): void {
    void this.loadModifierNames();
    if (this.productService.products().length > 0) return;
    const tenantId = this.tenantService.getCurrentTenantId();
    if (!tenantId) return;
    this.productService.fetchProductsWithPrices(tenantId).subscribe({
      error: (error) => {
        // Labels fall back to the product id
        if (!environment.production) {
          this.log.warn('Could not load products for affected item names', { error: String(error) });
        }
      },
    });
  }

  /** Payload lines the API rejection points at (empty when it does not identify any). */
  affectedItems(order: QueuedOrder): OrderItem[] {
    const rejection = order.rejection;
    if (!rejection) return [];
    return order.payload.items.filter((item) => isOffendingLine(rejection.code, rejection.params, item));
  }

  /** Modifier names from the offline cache, used to label removed defaults (the queue only stores ids). */
  private readonly modifierNames = signal<Record<string, string>>({});

  private async loadModifierNames(): Promise<void> {
    const names: Record<string, string> = {};
    const posIds = new Set(this.queueService.queuedOrders().map((o) => o.posId));
    for (const posId of posIds) {
      try {
        for (const modifier of (await this.modifierService.getCachedModifiers(posId)) ?? []) {
          names[modifier.id] = modifier.name;
        }
      } catch (error) {
        if (!environment.production) {
          this.log.warn('Could not load cached modifiers for removed ingredient names', { error: String(error) });
        }
      }
    }
    this.modifierNames.set(names);
  }

  /** Removed default ingredients (quantity 0) of the order, as "Sin X" labels per product. */
  removedDefaults(order: QueuedOrder): Array<{ product: string; labels: string[] }> {
    const names = this.modifierNames();
    return order.payload.items
      .map((item) => ({
        product: this.affectedItemLabel(item),
        labels: item.modifiers
          .filter((m) => m.quantity === 0)
          .map((m) => this.translate.instant('ORDER_SUMMARY.WITHOUT_MODIFIER', { name: names[m.modifierId] ?? m.modifierId })),
      }))
      .filter((entry) => entry.labels.length > 0);
  }

  /** Product name from the loaded catalog; the id when the product is not known. */
  affectedItemLabel(item: {
    productId: string;
    quantity: number;
    modifiers: Array<{ modifierId: string; quantity: number }>;
  }): string {
    return this.productService.products().find((p) => p.id === item.productId)?.name ?? item.productId;
  }

  /** Asks for confirmation before deleting a rejected order from the queue. */
  async confirmDiscard(order: QueuedOrder): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: this.translate.instant('ORDER_QUEUE.DISCARD_CONFIRM_TITLE'),
      message: this.translate.instant('ORDER_QUEUE.DISCARD_CONFIRM_MESSAGE'),
      buttons: [
        { text: this.translate.instant('COMMON.BUTTONS.CANCEL'), role: 'cancel' },
        {
          text: this.translate.instant('ORDER_QUEUE.DISCARD_CONFIRM_BUTTON'),
          role: 'destructive',
          handler: () => this.removeOrder(order),
        },
      ],
    });
    await alert.present();
  }

  /** Moves a rejected order back to the cart (minus the rejected lines) to fix and resubmit it. */
  async moveToCart(order: QueuedOrder): Promise<void> {
    try {
      const result = await this.queueService.moveRejectedOrderToCart(order.id);
      switch (result) {
        case 'moved':
          await this.router.navigate(['/cart']);
          break;
        case 'cart-not-empty':
          await this.notifications.warning(this.translate.instant('ORDER_QUEUE.CART_NOT_EMPTY'));
          break;
        case 'nothing-to-move':
          await this.notifications.warning(this.translate.instant('ORDER_QUEUE.NOTHING_TO_MOVE'));
          break;
        case 'catalog-unavailable':
          await this.notifications.warning(this.translate.instant('ORDER_QUEUE.CATALOG_UNAVAILABLE'));
          break;
      }
    } catch (error) {
      this.log.error('Move to cart failed', error);
      await this.showToast(this.translate.instant('ORDER_QUEUE.RETRY_FAILED'), 'danger');
    }
  }

  /**
   * Get status color for badge
   */
  getStatusColor(status: QueuedOrder['status']): string {
    switch (status) {
      case 'pending':
        return 'warning';
      case 'syncing':
        return 'primary';
      case 'out-of-sync':
      case 'rejected':
        return 'danger';
      case 'synced':
        return 'success';
      default:
        return 'medium';
    }
  }

  /** Badge variant: pending/syncing neutral, failed danger, synced success. */
  statusClass(status: QueuedOrder['status']): 'neutral' | 'danger' | 'success' {
    switch (status) {
      case 'out-of-sync':
      case 'rejected':
        return 'danger';
      case 'synced':
        return 'success';
      default:
        return 'neutral';
    }
  }

  /**
   * Get translated status text
   */
  getTranslatedStatus(status: QueuedOrder['status']): string {
    const statusKey = `ORDER_QUEUE.STATUS.${status.toUpperCase().replace('-', '_')}`;
    return this.translate.instant(statusKey);
  }

  /**
   * Format timestamp
   */
  formatDate(isoDate: string): string {
    return new Date(isoDate).toLocaleString();
  }

  /**
   * Show toast notification
   */
  private async showToast(message: string, color: 'success' | 'danger' | 'warning'): Promise<void> {
    const kind = color === 'danger' ? 'error' : color;
    await this.notifications[kind](message);
  }
}
