import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton, IonContent, IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSpinner, RefresherEventDetail
} from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { alertCircleOutline, chevronDownCircleOutline, chevronForward, receiptOutline } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { LoggerService } from '../../core/services/logger.service';
import { PosService } from '../../core/services/pos.service';
import { TenantService } from '../../core/services/tenant.service';
import { Order, OrderStatus } from '../../models/order.model';
import { OrderHistoryService } from '../../services/order-history.service';
import { shortOrderRef } from '../../core/utils/order-ref';
import { ORDER_STATUSES, orderStatusClass, orderStatusLabelKey } from '../../core/utils/order-status';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';

@Component({
  selector: 'app-order-history',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    IonContent,
    IonIcon,
    IonButton,
    IonSpinner,
    IonRefresher,
    IonRefresherContent,
    PageHeaderComponent,
    MoneyPipe,
  ],
  templateUrl: './order-history.page.html',
  styleUrls: ['./order-history.page.scss'],
})
export class OrderHistoryPage implements OnInit {
  private readonly log = inject(LoggerService).scope('order-history');
  private orderHistoryService = inject(OrderHistoryService);
  private posService = inject(PosService);
  private tenantService = inject(TenantService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  readonly shortRef = shortOrderRef;

  // Reactive state using signals
  orders = signal<Order[]>([]);
  isLoading = signal(false);
  error = signal<string | null>(null);

  /** Statuses offered by the filter, in lifecycle order. */
  readonly statuses = ORDER_STATUSES;
  /** Selected status filter (null = all); sent to the API as ?status=. */
  statusFilter = signal<OrderStatus | null>(null);

  constructor() {
    addIcons({alertCircleOutline,receiptOutline,chevronDownCircleOutline,chevronForward});
  }

  ngOnInit(): void {
    this.loadOrders();
  }

  /**
   * Load order history from the backend
   * Called on page init and when user pulls to refresh
   * Handles loading, error, and empty states
   */
  async loadOrders(event?: CustomEvent<RefresherEventDetail>): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);

    try {
      const tenantId = this.tenantService.getCurrentTenantId();
      const selectedPos = this.posService.getSelectedPos();

      if (!tenantId || !selectedPos) {
        this.error.set(this.translate.instant('ORDER_HISTORY.ERROR_MISSING_INFO'));
        this.isLoading.set(false);
        return;
      }

      // Fetch orders from the last 24 hours
      const status = this.statusFilter() ?? undefined;
      const orders = await firstValueFrom(
        this.orderHistoryService.getOrderHistory(tenantId, selectedPos.id, 24, 50, 0, status)
      );

      // Filter out orders without createdAt and sort in reverse chronological order (newest first)
      const filteredOrders = orders
        .filter(order => !!order.createdAt)
        .sort(
          (a, b) =>
            new Date(b.createdAt as string).getTime() - new Date(a.createdAt as string).getTime()
        );

      this.orders.set(filteredOrders);
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : this.translate.instant('ORDER_HISTORY.ERROR_LOAD_FAILED');
      this.error.set(errorMsg);
      this.log.error('Error loading orders', err);
    } finally {
      this.isLoading.set(false);

      // Complete the refresh event if it exists
      if (event?.target) {
        (event.target as any).complete();
      }
    }
  }

  /** Applies a status filter (null = all) and reloads the list from the API. */
  async setStatusFilter(status: OrderStatus | null): Promise<void> {
    this.statusFilter.set(status);
    await this.loadOrders();
  }

  async onRefresh(event: CustomEvent<RefresherEventDetail>): Promise<void> {
    await this.loadOrders(event);
  }

  /**
   * Navigate to order detail view
   * @param order The order to view details for
   */
  openOrderDetail(order: Order): void {
    const orderId = order.id || order.orderId;
    if (orderId) {
      this.router.navigate(['/order-history', orderId]);
    }
  }

  /**
   * Retry loading orders after an error
   */
  retryLoadOrders(): void {
    this.loadOrders();
  }

  /**
   * Get the status badge color based on order status
   */
  readonly statusClass = orderStatusClass;
  readonly statusLabel = orderStatusLabelKey;
}
