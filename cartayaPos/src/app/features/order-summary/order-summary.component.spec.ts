import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { ToastController } from '@ionic/angular/standalone';
import { signal, WritableSignal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { StockService } from '../../core/services/stock.service';
import { createStockStub } from '../../../testing/stock-stub';
import { OrderDetails, OrderItem, SelectedModifier } from '../../models/order.model';
import { NetworkService } from '../../core/services/network.service';
import { OrderService } from '../../core/services/order.service';
import { PosService } from '../../core/services/pos.service';
import { TenantService } from '../../core/services/tenant.service';
import { ProductService } from '../../core/services/product.service';
import { SettingsService } from '../../core/services/settings.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from '../../../assets/i18n/en.json';
import { Printer } from '../../services/printer';
import { OrderSummaryComponent } from './order-summary.component';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('OrderSummaryComponent', () => {
  const networkState = { isOnline: signal(true), apiReachable: signal(true) };
  let component: OrderSummaryComponent;
  let fixture: ComponentFixture<OrderSummaryComponent>;
  let mockOrderService: SpyObj<OrderService>;
  let orderItemsSig: WritableSignal<OrderItem[]>;
  let orderDetailsSig: WritableSignal<OrderDetails>;
  let orderTotalSig: WritableSignal<number>;
  let itemCountSig: WritableSignal<number>;
  let hasItemsSig: WritableSignal<boolean>;
  let mockPosService: SpyObj<PosService>;
  let stockStub: ReturnType<typeof createStockStub>;
  let mockTenantService: SpyObj<TenantService>;
  let mockProductService: SpyObj<ProductService>;
  let mockSettingsService: SpyObj<SettingsService>;
  let mockPrinter: SpyObj<Printer>;
  let mockRouter: SpyObj<Router>;
  let mockToastController: SpyObj<ToastController>;
  let mockAlertController: SpyObj<AlertController>;
  let mockAlert: SpyObj<HTMLIonAlertElement>;

  /** Makes the next alert resolve as if the user pressed the given button role */
  const userPresses = (role: string) =>
    mockAlert.onDidDismiss.mockReturnValue(Promise.resolve({ role }));

  // Test data
  const mockOrderItems: OrderItem[] = [
    {
      id: 'item-1',
      productId: 'prod-1',
      productName: 'Burger',
      basePrice: 10.0,
      quantity: 1,
      modifiers: [
        {
          modifierId: 'mod-1',
          name: 'Extra Cheese',
          priceDelta: 1.5,
          quantity: 2,
        },
      ],
      subtotal: 13.0,
    },
    {
      id: 'item-2',
      productId: 'prod-2',
      productName: 'Fries',
      basePrice: 3.5,
      quantity: 1,
      modifiers: [],
      subtotal: 3.5,
    },
  ];

  const mockSubmitOrderResponse = {
    orderId: 'order-123',
    status: 'completed',
    createdAt: '2024-01-15T12:00:00Z',
    items: [
      {
        productId: 'prod-1',
        name: 'Burger',
        quantity: 1,
        basePrice: 10.0,
        appliedModifiers: [{ modifierId: 'mod-1', name: 'Extra Cheese', priceDelta: 1.5 }],
        lineTotal: 13.0,
      },
      {
        productId: 'prod-2',
        name: 'Fries',
        quantity: 1,
        basePrice: 3.5,
        lineTotal: 3.5,
      },
    ],
    totalAmount: 16.5,
    currency: 'USD',
  };

  beforeEach(async () => {
    networkState.isOnline.set(true);
    networkState.apiReachable.set(true);
    orderItemsSig = signal<OrderItem[]>([]);
    orderTotalSig = signal(0);
    itemCountSig = signal(0);
    hasItemsSig = signal(false);

    orderDetailsSig = signal<OrderDetails>({ orderType: 'take_away', tableLabel: '', customerName: '' });
    mockOrderService = createSpyObj(
      'OrderService',
      ['addConfiguredProduct', 'removeItem', 'setItemQuantity', 'setItemNote', 'setOrderType', 'setTableLabel', 'setCustomerName', 'updateItemModifiers', 'clearOrder', 'submitOrder', 'repriceItems', 'remainingStock'],
      {
        orderDetails: orderDetailsSig,
        orderItems: orderItemsSig,
        orderTotal: orderTotalSig,
        itemCount: itemCountSig,
        hasItems: hasItemsSig,
        isSubmitting: signal(false),
      }
    );
    mockOrderService.remainingStock.mockReturnValue(Infinity);

    mockPosService = createSpyObj('PosService', ['getSelectedPos', 'clearSelection']);
    mockPosService.clearSelection.mockReturnValue(Promise.resolve());
    mockPosService.getSelectedPos.mockReturnValue({ id: 'pos-1' } as any);

    mockTenantService = createSpyObj('TenantService', ['getCurrentTenantId']);
    mockTenantService.getCurrentTenantId.mockReturnValue('tenant-1');

    mockSettingsService = createSpyObj('SettingsService', ['loadTenantSettings'], {
      currency: signal('USD'),
    });

    mockProductService = createSpyObj('ProductService', ['fetchProductsWithPrices']);
    mockProductService.fetchProductsWithPrices.mockReturnValue(of([]));

    mockPrinter = createSpyObj('Printer', [
      'scanForPrinters',
      'selectPrinter',
      'printSample',
      'printReceipt',
      'isUserManuallyDisconnected',
    ]);
    mockPrinter.selectedPrinter = null;
    mockPrinter.isUserManuallyDisconnected.mockReturnValue(false);

    mockRouter = createSpyObj('Router', ['navigate']);
    mockRouter.navigate.mockReturnValue(Promise.resolve(true));

    mockToastController = createSpyObj('ToastController', ['create']);
    const mockToast = createSpyObj('Toast', ['present']);
    mockToastController.create.mockReturnValue(Promise.resolve(mockToast as unknown as HTMLIonToastElement));

    mockAlertController = createSpyObj('AlertController', ['create']);
    mockAlert = createSpyObj('Alert', ['present', 'onDidDismiss']);
    mockAlert.present.mockReturnValue(Promise.resolve());
    mockAlert.onDidDismiss.mockReturnValue(Promise.resolve({ role: 'cancel' }));
    mockAlertController.create.mockReturnValue(Promise.resolve(mockAlert));

    stockStub = createStockStub();
    await TestBed.configureTestingModule({
      imports: [OrderSummaryComponent, TranslateModule.forRoot()],
      providers: [
        { provide: OrderService, useValue: mockOrderService },
        { provide: StockService, useValue: stockStub },
        { provide: NetworkService, useValue: networkState },
        { provide: PosService, useValue: mockPosService },
        { provide: TenantService, useValue: mockTenantService },
        { provide: SettingsService, useValue: mockSettingsService },
        { provide: ProductService, useValue: mockProductService },
        { provide: Printer, useValue: mockPrinter },
        { provide: Router, useValue: mockRouter },
        { provide: ToastController, useValue: mockToastController },
        { provide: AlertController, useValue: mockAlertController },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrderSummaryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('Reactive Data Binding', () => {
    it('should compute orderItems from OrderService', () => {
      // Setup
      orderItemsSig.set(mockOrderItems);

      // Act
      const items = component.orderItems();

      // Assert
      expect(items).toEqual(mockOrderItems);
    });

    it('should compute orderTotal from OrderService', () => {
      // Setup
      const expectedTotal = 16.5;
      orderTotalSig.set(expectedTotal);

      // Act
      const total = component.orderTotal();

      // Assert
      expect(total).toEqual(expectedTotal);
    });

    it('should compute itemCount from OrderService', () => {
      // Setup
      itemCountSig.set(2);

      // Act
      const count = component.itemCount();

      // Assert
      expect(count).toEqual(2);
    });

    it('should compute hasItems from OrderService', () => {
      // Setup
      hasItemsSig.set(true);

      // Act
      const hasItems = component.hasItems();

      // Assert
      expect(hasItems).toEqual(true);
    });

    it('should compute isSubmitting from OrderService', () => {
      // Setup
      

      // Act
      const isSubmitting = component.isSubmitting();

      // Assert
      expect(isSubmitting).toEqual(false);
    });
  });

  describe('Cancel Order', () => {
    it('should show an Ionic confirmation alert', async () => {
      await component.showCancelConfirmation();

      expect(mockAlertController.create).toHaveBeenCalled();
      const alertConfig = (mockAlertController.create as jest.Mock).mock.lastCall![0];
      expect(alertConfig.header).toBe('ORDER_SUMMARY.CANCEL_CONFIRMATION');
      expect(alertConfig.message).toBe('ORDER_SUMMARY.CANCEL_MESSAGE');
    });

    it('should keep the order when the user declines', async () => {
      userPresses('cancel');

      await component.showCancelConfirmation();

      expect(mockOrderService.clearOrder).not.toHaveBeenCalled();
    });

    it('should clear order and go to /products when the user accepts', async () => {
      userPresses('destructive');

      await component.showCancelConfirmation();

      expect(mockOrderService.clearOrder).toHaveBeenCalled();
      expect(mockRouter.navigate).toHaveBeenCalledWith(['/products']);
    });
  });

  describe('Cash Order', () => {
    beforeEach(() => {
      orderTotalSig.set(16.5);
      orderItemsSig.set(mockOrderItems);
      userPresses('confirm');
    });

    /** Opens the dialog, pays by card, confirms, and lets the async submit handlers finish */
    const confirmOrder = async () => {
      component.showCashConfirmation();
      component.selectPaymentMethod('card');
      await component.confirmPayment();
      await new Promise((resolve) => setTimeout(resolve, 50));
    };

    it('opens the payment dialog without submitting anything', () => {
      component.showCashConfirmation();
      fixture.detectChanges();

      expect(component.paymentOpen()).toBe(true);
      expect(fixture.nativeElement.querySelector('.pay')).toBeTruthy();
      expect(mockOrderService.submitOrder).not.toHaveBeenCalled();
    });

    it('requires a payment method: confirm is disabled until one is chosen', async () => {
      component.showCashConfirmation();
      expect(component.canConfirmPayment()).toBe(false);
      expect(component.buildPayment()).toBeNull();

      await component.confirmPayment();
      expect(mockOrderService.submitOrder).not.toHaveBeenCalled();
    });

    it('cash: shows change live and disables confirm while tendered < total', () => {
      component.showCashConfirmation();
      component.selectPaymentMethod('cash');

      component.setTenderedInput('10');
      expect(component.canConfirmPayment()).toBe(false);
      expect(component.changeDueCents()).toBe(0);

      component.setTenderedInput('20');
      expect(component.canConfirmPayment()).toBe(true);
      expect(component.changeDueCents()).toBe(350);
    });

    it('cash: confirm button is disabled in the DOM when tendered < total', () => {
      component.showCashConfirmation();
      component.selectPaymentMethod('cash');
      component.setTenderedInput('5');
      fixture.detectChanges();

      const confirm: HTMLElement = fixture.nativeElement.querySelector('.pay-confirm');
      expect(confirm.hasAttribute('disabled') || (confirm as any).disabled).toBeTruthy();
    });

    it('cash: quick buttons offer the exact total and next round amounts', () => {
      component.showCashConfirmation();
      component.selectPaymentMethod('cash');

      expect(component.quickAmountsCents()).toEqual([1650, 2000, 5000, 10000]);
      component.pickQuickAmount(2000);
      expect(component.tenderedCents()).toBe(2000);
      expect(component.changeDueCents()).toBe(350);
      component.pickQuickAmount(1650);
      expect(component.canConfirmPayment()).toBe(true);
    });

    it('cash: preselects the exact total as the amount received', () => {
      component.showCashConfirmation();
      component.selectPaymentMethod('cash');

      expect(component.tenderedCents()).toBe(1650);
      expect(component.canConfirmPayment()).toBe(true);
    });

    it('card: needs no amount', () => {
      component.showCashConfirmation();
      component.selectPaymentMethod('card');

      expect(component.canConfirmPayment()).toBe(true);
      expect(component.buildPayment()).toEqual({ method: 'card' });
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.tendered-input')).toBeNull();
    });

    it('warns in the dialog when offline and not when online', () => {
      component.showCashConfirmation();
      expect(component.offlineWarning()).toBe(false);
      networkState.isOnline.set(false);
      expect(component.offlineWarning()).toBe(true);
    });

    it('should submit order with the cash payment on confirmation', async () => {
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));

      component.showCashConfirmation();
      component.selectPaymentMethod('cash');
      component.setTenderedInput('20');
      await component.confirmPayment();

      expect(mockOrderService.submitOrder).toHaveBeenCalledWith('pos-1', 'tenant-1', {
        method: 'cash',
        amountTenderedCents: 2000,
      });
    });

    it('should submit order with the card payment on confirmation', async () => {
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));

      await confirmOrder();

      expect(mockOrderService.submitOrder).toHaveBeenCalledWith('pos-1', 'tenant-1', { method: 'card' });
    });

    it('prints the payment, order info and item notes on the receipt', async () => {
      orderDetailsSig.set({ orderType: 'dine_in', tableLabel: '12', customerName: 'Ana' });
      orderItemsSig.set([{ ...mockOrderItems[0], note: 'no onions' }, mockOrderItems[1]]);
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));
      mockPrinter.selectedPrinter = { address: 'AA:BB:CC:DD:EE:FF', name: 'Kitchen Printer' };
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      component.showCashConfirmation();
      component.selectPaymentMethod('cash');
      component.setTenderedInput('20');
      await component.confirmPayment();
      await new Promise((resolve) => setTimeout(resolve, 50));

      const receipt: string = mockPrinter.printReceipt.mock.calls[0][0];
      expect(receipt).toContain('Type: Dine in');
      expect(receipt).toContain('Table: 12');
      expect(receipt).toContain('Customer: Ana');
      expect(receipt).toContain('Note: no onions');
      expect(receipt).toContain('Payment: Cash');
      expect(receipt).toContain('Tendered: $20.00');
      expect(receipt).toContain('Change: $3.50');
    });

    it('should navigate to /products on successful order submission', async () => {
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));

      await confirmOrder();

      expect(mockRouter.navigate).toHaveBeenCalledWith(['/products']);
    });

    it('should navigate to /products even if receipt printing fails', async () => {
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));
      mockPrinter.selectedPrinter = { address: 'AA:BB:CC:DD:EE:FF', name: 'Kitchen Printer' };
      mockPrinter.printReceipt.mockReturnValue(Promise.reject(new Error('Printer offline')));

      await confirmOrder();

      expect(mockRouter.navigate).toHaveBeenCalledWith(['/products']);
      expect(mockToastController.create).toHaveBeenCalled();
    });

    it('prints through the browser fallback without a selected printer', async () => {
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));
      mockPrinter.selectedPrinter = null;
      (mockPrinter as { usesBrowserPrint: boolean }).usesBrowserPrint = true;
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      await confirmOrder();

      expect(mockPrinter.printReceipt).toHaveBeenCalled();
    });

    it('should attempt printing when a printer is selected', async () => {
      mockOrderService.submitOrder.mockReturnValue(of(mockSubmitOrderResponse));
      mockPrinter.selectedPrinter = { address: 'AA:BB:CC:DD:EE:FF', name: 'Kitchen Printer' };
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      await confirmOrder();

      expect(mockPrinter.printReceipt).toHaveBeenCalled();
    });

    it('should handle missing PoS or Tenant ID', async () => {
      mockPosService.getSelectedPos.mockReturnValue(null);

      await confirmOrder();

      expect(mockToastController.create).toHaveBeenCalled();
      expect(mockOrderService.submitOrder).not.toHaveBeenCalled();
    });

    describe('rejected orders', () => {
      /** Lets the error alert be dismissed and returns the last alert config */
      const submitFailingWith = async (status: number, body: unknown = {}) => {
        mockOrderService.submitOrder.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status, error: body }))
        );
        await confirmOrder();
        const errorAlert = (mockAlertController.create as jest.Mock).mock.calls
          .map((c) => c[0])
          .find((cfg) => cfg.header === 'ORDER_SUMMARY.ERRORS.TITLE');
        return errorAlert;
      };

      it('should explain that the user is not assigned to the PoS and go back to PoS selection', async () => {
        const errorAlert = await submitFailingWith(403, { code: 'POS_NOT_ASSIGNED', message: 'English' });

        expect(errorAlert?.message).toBe('API_ERRORS.POS_NOT_ASSIGNED');
        expect(mockPosService.clearSelection).toHaveBeenCalled();
        expect(mockRouter.navigate).toHaveBeenCalledWith(['/pos-selection']);
        expect(mockOrderService.clearOrder).not.toHaveBeenCalled();
      });

      it('should explain the PoS no longer exists and go to PoS selection', async () => {
        const errorAlert = await submitFailingWith(404, { code: 'POS_NOT_FOUND' });

        expect(errorAlert?.message).toBe('API_ERRORS.POS_NOT_FOUND');
        expect(mockPosService.clearSelection).toHaveBeenCalled();
        expect(mockRouter.navigate).toHaveBeenCalledWith(['/pos-selection']);
        // The cart is kept
        expect(mockOrderService.clearOrder).not.toHaveBeenCalled();
      });

      it('should show a permissions message without leaving the screen on MISSING_PERMISSIONS', async () => {
        const errorAlert = await submitFailingWith(403, { code: 'MISSING_PERMISSIONS' });

        expect(errorAlert?.message).toBe('API_ERRORS.MISSING_PERMISSIONS');
        expect(mockPosService.clearSelection).not.toHaveBeenCalled();
      });

      it('should keep the cart and name the product on INSUFFICIENT_STOCK', async () => {
        const errorAlert = await submitFailingWith(422, {
          code: 'INSUFFICIENT_STOCK',
          params: { productId: 'p-unknown', available: 1, requested: 3 },
        });

        expect(errorAlert?.message).toBe('API_ERRORS.INSUFFICIENT_STOCK');
        expect(mockOrderService.clearOrder).not.toHaveBeenCalled();
        expect(mockOrderService.removeItem).not.toHaveBeenCalled();
        expect(component.stockErrorProductId()).toBe('p-unknown');
      });

      it('should show the available units of this PoS and refresh the stock on INSUFFICIENT_STOCK', async () => {
        await submitFailingWith(422, {
          code: 'INSUFFICIENT_STOCK',
          params: { productId: 'p-1', available: 0, requested: 2 },
        });

        expect(stockStub.setAvailable).toHaveBeenCalledWith('p-1', 0);
        expect(stockStub.fetchStock).toHaveBeenCalledWith('tenant-1', 'pos-1');
      });

      it('should not touch the stock on other errors', async () => {
        await submitFailingWith(422, { code: 'TOTAL_MISMATCH' });

        expect(stockStub.setAvailable).not.toHaveBeenCalled();
        expect(stockStub.fetchStock).not.toHaveBeenCalled();
      });

      it('should refresh prices on TOTAL_MISMATCH', async () => {
        await submitFailingWith(422, { code: 'TOTAL_MISMATCH' });

        expect(mockProductService.fetchProductsWithPrices).toHaveBeenCalledWith('tenant-1', true);
        expect(mockSettingsService.loadTenantSettings).toHaveBeenCalledWith('tenant-1');
      });

      it('should reprice the cart with the refreshed prices on TOTAL_MISMATCH', async () => {
        const fresh = [{ id: 'prod-1', defaultPrice: { id: 'p', amount: 4.25, currency: 'EUR' } }];
        mockProductService.fetchProductsWithPrices.mockReturnValue(of(fresh as any));

        await submitFailingWith(422, { code: 'TOTAL_MISMATCH' });

        expect(mockOrderService.repriceItems).toHaveBeenCalledWith(fresh);
      });

      it('should remove the rejected cart line using the productId param', async () => {
        orderItemsSig.set(mockOrderItems);
        const rejected = mockOrderItems[0];

        await submitFailingWith(404, { code: 'PRODUCT_NOT_FOUND', params: { productId: rejected.productId } });

        expect(mockOrderService.removeItem).toHaveBeenCalledWith(rejected.id as string);
      });

      it('should show UNKNOWN_ERROR for unknown codes and never queue/navigate', async () => {
        const errorAlert = await submitFailingWith(500, { code: 'WHATEVER', message: 'English' });

        expect(errorAlert?.message).toBe('API_ERRORS.UNKNOWN_ERROR');
        expect(mockRouter.navigate).not.toHaveBeenCalledWith(['/pos-selection']);
      });
    });
  });

  describe('Receipt', () => {
    it('should print a removed default (quantity 0) as "Sin X"', () => {
      const receipt = (component as unknown as { formatReceipt(r: unknown): string }).formatReceipt({
        items: [
          {
            name: 'Burger',
            lineTotal: 10,
            appliedModifiers: [
              { modifierId: 'm1', name: 'Pickles', quantity: 0 },
              { modifierId: 'm2', name: 'Extra Cheese', quantity: 1 },
            ],
          },
        ],
        totalAmount: 10,
      });
      expect(receipt).toContain(' - ORDER_SUMMARY.WITHOUT_MODIFIER\n');
      expect(receipt).toContain(' - Extra Cheese\n');
      expect(receipt).not.toContain(' - Pickles');
    });
  });

  describe('Edit Item', () => {
    it('should navigate to modifiers page with item context', async () => {
      // Setup
      orderItemsSig.set(mockOrderItems);

      // Act
      await component.editItem('item-1');

      // Assert
      expect(mockRouter.navigate).toHaveBeenCalledWith(
        ['/products', 'prod-1', 'modifiers'],
        expect.objectContaining({
          state: expect.objectContaining({
            itemId: 'item-1',
            isEditing: true,
          }),
        })
      );
    });

    it('should not navigate for non-existent item', async () => {
      // Setup
      orderItemsSig.set(mockOrderItems);

      // Act
      await component.editItem('item-999');

      // Assert
      expect(mockRouter.navigate).not.toHaveBeenCalled();
    });
  });

  describe('Remove Item', () => {
    beforeEach(() => {
      orderItemsSig.set(mockOrderItems);
    });

    it('should ask for confirmation and not remove when declined', async () => {
      userPresses('cancel');

      await component.removeItem('item-1');

      expect(mockAlertController.create).toHaveBeenCalled();
      expect(mockOrderService.removeItem).not.toHaveBeenCalled();
    });

    it('should remove the item and show a toast when confirmed', async () => {
      userPresses('destructive');

      await component.removeItem('item-1');

      expect(mockOrderService.removeItem).toHaveBeenCalledWith('item-1');
      expect(mockToastController.create).toHaveBeenCalled();
    });
  });

  describe('Quantity', () => {
    it('should increase the quantity of a line', () => {
      orderItemsSig.set(mockOrderItems);

      component.changeQuantity('item-1', 1);

      expect(mockOrderService.setItemQuantity).toHaveBeenCalledWith('item-1', 2);
    });
  });

  describe('Track By Function', () => {
    it('should track items by ID for proper change detection', () => {
      // Act
      const id = component.trackByItemId(0, mockOrderItems[0]);

      // Assert
      expect(id).toEqual('item-1');
    });
  });

  describe('Component Lifecycle', () => {
     it('should initialize correctly', () => {
       // Assert
       expect(component).toBeTruthy();
     });
   });

   describe('Modifier Pricing Calculation', () => {
     describe('calculateModifierCharge', () => {
       it('should calculate charge when selected quantity > included quantity', () => {
         // Setup: Jamon +€1.00, includedQuantity=1, user selected 3
         const modifier: SelectedModifier = {
           modifierId: 'mod-jamon',
           name: 'Jamon',
           priceDelta: 1.0,
           quantity: 3,
           includedQuantity: 1,
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);

         // Assert
         // billableQuantity = max(0, 3 - 1) = 2
         // charge = 2 × €1.00 = €2.00
         expect(charge).toEqual(2.0);
       });

       it('should return 0 when selected quantity equals included quantity', () => {
         // Setup: Jamon +€1.00, includedQuantity=1, user selected 1
         const modifier: SelectedModifier = {
           modifierId: 'mod-jamon',
           name: 'Jamon',
           priceDelta: 1.0,
           quantity: 1,
           includedQuantity: 1,
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);

         // Assert
         // billableQuantity = max(0, 1 - 1) = 0
         // charge = 0 × €1.00 = €0.00
         expect(charge).toEqual(0);
       });

       it('should return 0 when selected quantity < included quantity', () => {
         // Setup: Jamon +€1.00, includedQuantity=5, user selected 2
         const modifier: SelectedModifier = {
           modifierId: 'mod-jamon',
           name: 'Jamon',
           priceDelta: 1.0,
           quantity: 2,
           includedQuantity: 5,
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);

         // Assert
         // billableQuantity = max(0, 2 - 5) = 0
         // charge = 0 × €1.00 = €0.00
         expect(charge).toEqual(0);
       });

       it('should handle negative price delta (discount)', () => {
         // Setup: Discount -€0.50, includedQuantity=0, user selected 2
         const modifier: SelectedModifier = {
           modifierId: 'mod-discount',
           name: 'Discount',
           priceDelta: -0.5,
           quantity: 2,
           includedQuantity: 0,
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);

         // Assert
         // billableQuantity = max(0, 2 - 0) = 2
         // charge = 2 × (-€0.50) = -€1.00
         expect(charge).toEqual(-1.0);
       });

       it('should treat missing includedQuantity as 0', () => {
         // Setup: Modifier without includedQuantity
         const modifier: SelectedModifier = {
           modifierId: 'mod-cheese',
           name: 'Extra Cheese',
           priceDelta: 1.5,
           quantity: 2,
           // includedQuantity is undefined
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);

         // Assert
         // billableQuantity = max(0, 2 - 0) = 2
         // charge = 2 × €1.50 = €3.00
         expect(charge).toEqual(3.0);
       });

       it('should handle zero quantity', () => {
         // Setup: User selected 0 (edge case)
         const modifier: SelectedModifier = {
           modifierId: 'mod-cheese',
           name: 'Extra Cheese',
           priceDelta: 1.5,
           quantity: 0,
           includedQuantity: 1,
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);

         // Assert
         // billableQuantity = max(0, 0 - 1) = 0
         expect(charge).toEqual(0);
       });
     });

     describe('formatModifierPrice', () => {
       beforeEach(() => {
         const translate = TestBed.inject(TranslateService);
         translate.setTranslation('en', en);
         translate.use('en');
       });

       it('should return "(included)" when charge is 0', () => {
         // Setup: Modifier fully covered by includedQuantity
         const modifier: SelectedModifier = {
           modifierId: 'mod-jamon',
           name: 'Jamon',
           priceDelta: 1.0,
           quantity: 1,
           includedQuantity: 1,
         };

         // Act
         const formatted = component.formatModifierPrice(modifier);

         // Assert
         expect(formatted).toEqual('(included)');
       });

       it('should format positive charge with + sign and currency', () => {
         // Setup: Modifier with positive charge
         const modifier: SelectedModifier = {
           modifierId: 'mod-cheese',
           name: 'Extra Cheese',
           priceDelta: 1.5,
           quantity: 2,
           includedQuantity: 0,
         };

         // Act
         const formatted = component.formatModifierPrice(modifier);

         // Assert
         // charge = 2 × $1.50 = $3.00
         // With USD, should format as $3.00
         expect(formatted).toMatch(/\(\+\$3\.00\)/);
       });

       it('should format negative charge with - sign and currency', () => {
         // Setup: Discount modifier
         const modifier: SelectedModifier = {
           modifierId: 'mod-discount',
           name: 'Discount',
           priceDelta: -0.5,
           quantity: 2,
           includedQuantity: 0,
         };

         // Act
         const formatted = component.formatModifierPrice(modifier);

         // Assert
         // charge = 2 × (-$0.50) = -$1.00
         // Formatter should show -$1.00 with currency
         expect(formatted).toMatch(/\(-\$1\.00\)/);
       });

       it('should round to 2 decimal places', () => {
         // Setup: Modifier with fractional price
         const modifier: SelectedModifier = {
           modifierId: 'mod-special',
           name: 'Special',
           priceDelta: 1.234567,
           quantity: 2,
           includedQuantity: 0,
         };

         // Act
         const formatted = component.formatModifierPrice(modifier);

         // Assert
         // charge = 2 × $1.234567 = $2.469134 → $2.47
         expect(formatted).toMatch(/\(\+\$2\.47\)/);
       });

       it('should format zero charge as "(included)" not "+$0.00"', () => {
         // Setup: Modifier partially included
         const modifier: SelectedModifier = {
           modifierId: 'mod-sauce',
           name: 'Sauce',
           priceDelta: 0.5,
           quantity: 2,
           includedQuantity: 2,
         };

         // Act
         const formatted = component.formatModifierPrice(modifier);

         // Assert
         expect(formatted).toEqual('(included)');
       });

       it('should show the included count when more than included is selected at no charge', () => {
         const modifier: SelectedModifier = {
           modifierId: 'mod-sugar',
           name: 'Sugar',
           priceDelta: 0,
           quantity: 3,
           includedQuantity: 1,
         };

         expect(component.formatModifierPrice(modifier)).toEqual('(1 included)');
       });

       it('should show the included count together with the charge', () => {
         const modifier: SelectedModifier = {
           modifierId: 'mod-sugar',
           name: 'Sugar',
           priceDelta: 1,
           quantity: 3,
           includedQuantity: 1,
         };

         expect(component.formatModifierPrice(modifier)).toMatch(/^\(1 included, \+\$2\.00\)$/);
       });

       it('should handle real-world scenario: Jamon with includedQuantity=1', () => {
         // Setup: Bug scenario - Sandwich €4.00, Jamon +€1.00, includedQuantity=1, user selected 1
         const modifier: SelectedModifier = {
           modifierId: 'mod-jamon',
           name: 'Jamon',
           priceDelta: 1.0,
           quantity: 1,
           includedQuantity: 1,
         };

         // Act
         const charge = component.calculateModifierCharge(modifier);
         const formatted = component.formatModifierPrice(modifier);

         // Assert
         // Expected: charge = 0 (no billable quantity)
         // Expected: display = "(included)"
         expect(charge).toEqual(0);
         expect(formatted).toEqual('(included)');
       });
     });
   });
 });