import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController as LegacyAlertController } from '@ionic/angular';
import { AlertController, LoadingController, ToastController } from '@ionic/angular/standalone';
import { of, throwError } from 'rxjs';
import { ModifierService } from '../../core/services/modifier.service';
import { ProductService } from '../../core/services/product.service';
import { TenantService } from '../../core/services/tenant.service';
import { NotificationService } from '../../core/services/notification.service';
import { NetworkService } from '../../core/services/network.service';
import { OrderQueueService, QueuedOrder } from '../../core/services/order-queue.service';
import { SyncCoordinatorService } from '../../core/services/sync-coordinator.service';
import { OrderQueuePage } from './order-queue.page';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('OrderQueuePage', () => {
  let component: OrderQueuePage;
  let fixture: ComponentFixture<OrderQueuePage>;
  let syncCoordinator: SpyObj<SyncCoordinatorService>;
  let networkService: SpyObj<NetworkService>;
  let queueService: SpyObj<OrderQueueService>;
  let queuedOrders: jest.Mock;
  let alertCtrl: SpyObj<AlertController>;
  let notifications: SpyObj<NotificationService>;
  let router: SpyObj<Router>;
  let catalogProducts: Array<{ id: string; name: string }>;
  let productService: SpyObj<ProductService>;

  beforeEach(async () => {
    const queueServiceSpy = createSpyObj<OrderQueueService>('OrderQueueService', ['retryAll', 'retryOne', 'remove', 'moveRejectedOrderToCart'], {
      totalQueueSize: jest.fn().mockReturnValue(0),
      pendingCount: jest.fn().mockReturnValue(0),
      outOfSyncCount: jest.fn().mockReturnValue(0),
      queuedOrders: jest.fn().mockReturnValue([]),
    });
    const syncCoordinatorSpy = createSpyObj<SyncCoordinatorService>('SyncCoordinatorService', ['syncQueue'], {
      syncState: jest.fn().mockReturnValue({ isSyncing: false, lastSyncAt: null, lastSyncResult: null }),
    });
    const networkServiceSpy = createSpyObj<NetworkService>('NetworkService', ['getIsOnline'], {
      isOnline: jest.fn().mockReturnValue(true),
      apiReachable: jest.fn().mockReturnValue(true),
    });
    const loadingCtrlSpy = createSpyObj<LoadingController>('LoadingController', ['create']);
    const toastCtrlSpy = createSpyObj<ToastController>('ToastController', ['create']);
    const alertCtrlSpy = createSpyObj<AlertController>('AlertController', ['create']);
    alertCtrlSpy.create.mockResolvedValue({ present: () => Promise.resolve(), onDidDismiss: () => Promise.resolve({}) } as never);
    const notificationsSpy = createSpyObj<NotificationService>('NotificationService', ['success', 'error', 'warning', 'info', 'dismiss']);
    catalogProducts = [{ id: 'prod-A', name: 'Burger Now' }];
    const productServiceSpy = createSpyObj<ProductService>('ProductService', ['fetchProductsWithPrices'], {
      products: jest.fn().mockImplementation(() => catalogProducts),
    });
    productServiceSpy.fetchProductsWithPrices.mockReturnValue(of([]));
    const tenantServiceSpy = createSpyObj<TenantService>('TenantService', ['getCurrentTenantId']);
    tenantServiceSpy.getCurrentTenantId.mockReturnValue('tenant-1');
    const routerSpy = createSpyObj<Router>('Router', ['navigate']);
    routerSpy.navigate.mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [OrderQueuePage, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: OrderQueueService, useValue: queueServiceSpy },
        { provide: SyncCoordinatorService, useValue: syncCoordinatorSpy },
        { provide: NetworkService, useValue: networkServiceSpy },
        { provide: LoadingController, useValue: loadingCtrlSpy },
        { provide: ToastController, useValue: toastCtrlSpy },
        { provide: AlertController, useValue: alertCtrlSpy },
        { provide: LegacyAlertController, useValue: alertCtrlSpy },
        { provide: NotificationService, useValue: notificationsSpy },
        { provide: Router, useValue: routerSpy },
        { provide: ProductService, useValue: productServiceSpy },
        { provide: TenantService, useValue: tenantServiceSpy },
        {
          provide: ModifierService,
          useValue: {
            getCachedModifiers: jest.fn().mockResolvedValue([{ id: 'mod-default', name: 'Pickles' }]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrderQueuePage);
    component = fixture.componentInstance;
    syncCoordinator = TestBed.inject(SyncCoordinatorService) as SpyObj<SyncCoordinatorService>;
    networkService = TestBed.inject(NetworkService) as SpyObj<NetworkService>;
    queueService = TestBed.inject(OrderQueueService) as SpyObj<OrderQueueService>;
    queuedOrders = (queueService as unknown as { queuedOrders: jest.Mock }).queuedOrders;
    alertCtrl = TestBed.inject(AlertController) as SpyObj<AlertController>;
    notifications = TestBed.inject(NotificationService) as SpyObj<NotificationService>;
    router = TestBed.inject(Router) as SpyObj<Router>;
    productService = TestBed.inject(ProductService) as SpyObj<ProductService>;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('getStatusColor', () => {
    it('should return warning for pending', () => {
      expect(component.getStatusColor('pending')).toBe('warning');
    });

    it('should return primary for syncing', () => {
      expect(component.getStatusColor('syncing')).toBe('primary');
    });

    it('should return danger for out-of-sync', () => {
      expect(component.getStatusColor('out-of-sync')).toBe('danger');
    });

    it('should return success for synced', () => {
      expect(component.getStatusColor('synced')).toBe('success');
    });
  });

  describe('formatDate', () => {
    it('should format ISO date string', () => {
      const isoDate = '2025-11-13T12:00:00Z';
      const result = component.formatDate(isoDate);
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
    });
  });

  describe('handleRefresh', () => {
    it('should call syncQueue when online', async () => {
      networkService.getIsOnline.mockReturnValue(true);
      const event = { target: { complete: jest.fn() } };

      await component.handleRefresh(event);

      expect(syncCoordinator.syncQueue).toHaveBeenCalled();
      expect(event.target.complete).toHaveBeenCalled();
    });

    it('should not call syncQueue when offline', async () => {
      networkService.getIsOnline.mockReturnValue(false);
      const event = { target: { complete: jest.fn() } };

      await component.handleRefresh(event);

      expect(syncCoordinator.syncQueue).not.toHaveBeenCalled();
      expect(event.target.complete).toHaveBeenCalled();
    });
  });

  // ===== Rejected orders (API client errors) =====

  describe('removed default ingredients', () => {
    it('lists quantity-0 modifiers as "Sin X" using cached modifier names', async () => {
      const order = {
        id: 'queue-2',
        orderId: null,
        posId: 'pos-1',
        tenantId: 'tenant-1',
        payload: {
          items: [
            { productId: 'prod-A', quantity: 1, modifiers: [{ modifierId: 'mod-default', quantity: 0 }, { modifierId: 'mod-x', quantity: 2 }] },
          ],
          totalAmount: 5,
          currency: 'USD',
        },
        retryCount: 0,
        maxRetries: 10,
        status: 'pending',
        createdAt: '2025-11-13T12:00:00Z',
        lastAttemptAt: null,
        error: null,
      } as QueuedOrder;
      queuedOrders.mockReturnValue([order]);

      await (component as unknown as { loadModifierNames(): Promise<void> }).loadModifierNames();

      const entries = component.removedDefaults(order);
      expect(entries).toHaveLength(1);
      expect(entries[0].labels).toEqual(['ORDER_SUMMARY.WITHOUT_MODIFIER']);
    });

    it('returns nothing when no modifier was removed', () => {
      const order = {
        payload: { items: [{ productId: 'p', quantity: 1, modifiers: [{ modifierId: 'm', quantity: 1 }] }] },
      } as QueuedOrder;
      expect(component.removedDefaults(order)).toEqual([]);
    });
  });

  describe('rejected orders', () => {
    const rejectedOrder = (overrides: Partial<QueuedOrder> = {}): QueuedOrder => ({
      id: 'queue-1',
      orderId: null,
      posId: 'pos-1',
      tenantId: 'tenant-1',
      payload: {
        items: [
          { productId: 'prod-A', quantity: 2, modifiers: [{ modifierId: 'mod-bad', quantity: 1 }] },
          { productId: 'prod-B', quantity: 1, modifiers: [] },
        ],
        totalAmount: 10,
        currency: 'USD',
      },
      retryCount: 0,
      maxRetries: 10,
      status: 'rejected',
      createdAt: '2025-11-13T12:00:00Z',
      lastAttemptAt: null,
      error: null,
      rejection: {
        httpStatus: 422,
        code: 'MODIFIER_INACTIVE',
        params: { modifierId: 'mod-bad' },
        rejectedAt: '2025-11-13T12:05:00Z',
      },
      metadata: { orderNumber: 'ORD-1', total: 10, itemCount: 2 },
      ...overrides,
    });

    const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const button = (key: string): HTMLButtonElement | undefined =>
      Array.from(root().querySelectorAll('button')).find((b) => b.textContent?.includes(key));

    function render(order: QueuedOrder): void {
      queuedOrders.mockReturnValue([order]);
      (queueService as unknown as { totalQueueSize: jest.Mock }).totalQueueSize.mockReturnValue(1);
      fixture.detectChanges();
    }

    it('shows the translated API error from rejection.code (API_ERRORS.<CODE>)', () => {
      render(rejectedOrder());

      expect(root().textContent).toContain('API_ERRORS.MODIFIER_INACTIVE');
    });

    it('shows the translated rejected status badge', () => {
      render(rejectedOrder());

      expect(root().textContent).toContain('ORDER_QUEUE.STATUS.REJECTED');
    });

    it('does not offer a retry action for a rejected order', () => {
      render(rejectedOrder());

      expect(button('ORDER_QUEUE.RETRY_ONE')).toBeUndefined();
    });

    it('offers Discard and Move to cart actions', () => {
      render(rejectedOrder());

      expect(button('ORDER_QUEUE.DISCARD')).toBeDefined();
      expect(button('ORDER_QUEUE.MOVE_TO_CART')).toBeDefined();
    });

    it('still offers retry for an out-of-sync order and no Move to cart', () => {
      render(rejectedOrder({ status: 'out-of-sync', rejection: undefined, errorCode: 'SERVER_UNREACHABLE' }));

      expect(button('ORDER_QUEUE.RETRY_ONE')).toBeDefined();
      expect(button('ORDER_QUEUE.MOVE_TO_CART')).toBeUndefined();
    });

    it('affectedItems() returns the payload lines hit by the rejection', () => {
      expect(component.affectedItems(rejectedOrder()).map((i) => i.productId)).toEqual(['prod-A']);
    });

    it('affectedItems() is empty when the rejection does not point at any line', () => {
      const order = rejectedOrder({
        rejection: { httpStatus: 400, code: 'VALIDATION_ERROR', params: {}, rejectedAt: '2025-11-13T12:05:00Z' },
      });

      expect(component.affectedItems(order)).toEqual([]);
    });

    describe('product names on a cold load', () => {
      // Hook assumed: component init (ngOnInit / constructor), i.e. fixture.detectChanges().
      it('fetches the catalog once for the current tenant when ProductService.products() is empty', async () => {
        catalogProducts = [];

        fixture.detectChanges();
        await fixture.whenStable();

        expect(productService.fetchProductsWithPrices).toHaveBeenCalledTimes(1);
        expect(productService.fetchProductsWithPrices.mock.lastCall?.[0]).toBe('tenant-1');
      });

      it('does not fetch when the products are already loaded', async () => {
        catalogProducts = [{ id: 'prod-A', name: 'Burger Now' }];

        fixture.detectChanges();
        await fixture.whenStable();

        expect(productService.fetchProductsWithPrices).not.toHaveBeenCalled();
      });

      it('keeps working and falls back to productId labels when the fetch fails', async () => {
        catalogProducts = [];
        productService.fetchProductsWithPrices.mockReturnValue(throwError(() => new Error('offline')));

        fixture.detectChanges();
        await fixture.whenStable();

        expect(component.affectedItemLabel({ productId: 'prod-A', quantity: 1, modifiers: [] })).toBe('prod-A');
      });
    });

    describe('affected lines display', () => {
      it('affectedItemLabel() returns the product name from ProductService.products', () => {
        expect(component.affectedItemLabel({ productId: 'prod-A', quantity: 2, modifiers: [] })).toBe('Burger Now');
      });

      it('affectedItemLabel() falls back to the productId when the product is not in the catalog', () => {
        expect(component.affectedItemLabel({ productId: 'prod-unknown', quantity: 1, modifiers: [] })).toBe('prod-unknown');
      });

      it('shows the product name of each affected line on a rejected order', () => {
        render(rejectedOrder());

        expect(root().textContent).toContain('Burger Now');
        expect(root().textContent).not.toContain('prod-A');
      });

      it('shows the productId when the affected product is not in the catalog', () => {
        catalogProducts = [];
        render(rejectedOrder());

        expect(root().textContent).toContain('prod-A');
      });
    });

    it('getStatusColor() and statusClass() treat rejected as danger', () => {
      expect(component.getStatusColor('rejected')).toBe('danger');
      expect(component.statusClass('rejected')).toBe('danger');
    });

    describe('confirmDiscard()', () => {
      /** The confirm button is the one with a handler; the other one dismisses. */
      async function openConfirm(): Promise<{ confirm?: () => unknown; cancel?: unknown }> {
        await component.confirmDiscard(rejectedOrder());
        const opts = alertCtrl.create.mock.lastCall?.[0] as {
          buttons: Array<{ role?: string; handler?: () => unknown }>;
        };
        return {
          confirm: opts.buttons.find((b) => b.handler)?.handler,
          cancel: opts.buttons.find((b) => b.role === 'cancel'),
        };
      }

      it('opens a confirmation alert and does not discard before the user confirms', async () => {
        const { cancel } = await openConfirm();

        expect(alertCtrl.create).toHaveBeenCalledTimes(1);
        expect(cancel).toBeDefined();
        expect(queueService.remove).not.toHaveBeenCalled();
      });

      it('removes the order from the queue when the user confirms', async () => {
        queueService.remove.mockResolvedValue();
        const { confirm } = await openConfirm();

        await confirm?.();

        expect(queueService.remove).toHaveBeenCalledTimes(1);
        expect(queueService.remove).toHaveBeenCalledWith('queue-1');
      });
    });

    describe('moveToCart()', () => {
      it('shows ORDER_QUEUE.NOTHING_TO_MOVE and does not navigate when every line is offending', async () => {
        queueService.moveRejectedOrderToCart.mockResolvedValue('nothing-to-move');

        await component.moveToCart(rejectedOrder());

        expect(notifications.warning).toHaveBeenCalledWith('ORDER_QUEUE.NOTHING_TO_MOVE');
        expect(router.navigate).not.toHaveBeenCalled();
      });

      it('moves the order and navigates to /cart when the cart was empty', async () => {
        queueService.moveRejectedOrderToCart.mockResolvedValue('moved');

        await component.moveToCart(rejectedOrder());

        expect(queueService.moveRejectedOrderToCart).toHaveBeenCalledTimes(1);
        expect(queueService.moveRejectedOrderToCart).toHaveBeenCalledWith('queue-1');
        expect(router.navigate).toHaveBeenCalledWith(['/cart']);
      });

      it('shows ORDER_QUEUE.CATALOG_UNAVAILABLE and does not navigate when the catalog cannot be loaded', async () => {
        queueService.moveRejectedOrderToCart.mockResolvedValue('catalog-unavailable');

        await component.moveToCart(rejectedOrder());

        expect(notifications.warning).toHaveBeenCalledWith('ORDER_QUEUE.CATALOG_UNAVAILABLE');
        expect(router.navigate).not.toHaveBeenCalled();
      });

      it('shows ORDER_QUEUE.CART_NOT_EMPTY and does not navigate when the cart has items', async () => {
        queueService.moveRejectedOrderToCart.mockResolvedValue('cart-not-empty');

        await component.moveToCart(rejectedOrder());

        expect(notifications.warning).toHaveBeenCalledWith('ORDER_QUEUE.CART_NOT_EMPTY');
        expect(router.navigate).not.toHaveBeenCalled();
        expect(alertCtrl.create).not.toHaveBeenCalled(); // no replace/merge dialog
      });
    });
  });
});
