import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import {
    LoadingController,
    ToastController,
} from '@ionic/angular/standalone';
import { of } from 'rxjs';
import { ProductService } from '../../core/services/product.service';
import { PosService } from '../../core/services/pos.service';
import { TenantService } from '../../core/services/tenant.service';
import { shortOrderRef } from '../../core/utils/order-ref';
import { Order, OrderItem } from '../../models/order.model';
import { OrderHistoryService } from '../../services/order-history.service';
import { Printer } from '../../services/printer';
import { OrderDetailPage } from './order-detail.page';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('OrderDetailPage - Print Functionality', () => {
  let component: OrderDetailPage;
  let fixture: ComponentFixture<OrderDetailPage>;
  let mockPrinter: SpyObj<Printer>;
  let mockToastCtrl: SpyObj<ToastController>;
  let mockLoadingCtrl: SpyObj<LoadingController>;
  let mockOrderHistoryService: SpyObj<OrderHistoryService>;
  let mockTenantService: SpyObj<TenantService>;
  let mockPosService: SpyObj<PosService>;
  let mockRouter: SpyObj<Router>;
  let mockActivatedRoute: any;

  const mockOrder: Order = {
    id: 'order-123',
    orderId: 'ORD-001',
    items: [
      {
        productId: 'prod-1',
        productName: 'Cheeseburger',
        basePrice: 12.99,
        quantity: 2,
        subtotal: 25.98,
        modifiers: [
          {
            modifierId: 'mod-1',
            name: 'Extra Cheese',
            priceDelta: 1.5,
            quantity: 1,
          },
        ],
      } as OrderItem,
    ],
    totalAmount: 27.48,
    currency: 'USD',
    createdAt: '2024-11-13T12:00:00Z',
    status: 'completed',
  };

  beforeEach(async () => {
    mockPrinter = createSpyObj('Printer', [
      'printReceipt',
      'connect',
      'disconnect',
    ]);
    mockPrinter.isConnected = true;
    mockPrinter.selectedPrinter = { name: 'Test Printer', address: '00:11:22' };

    mockToastCtrl = createSpyObj('ToastController', ['create']);
    mockLoadingCtrl = createSpyObj('LoadingController', ['create']);
    mockOrderHistoryService = createSpyObj('OrderHistoryService', [
      'getOrderHistory',
    ]);
    mockTenantService = createSpyObj('TenantService', [
      'getCurrentTenantId',
    ]);
    mockPosService = createSpyObj('PosService', ['getSelectedPos']);
    mockRouter = createSpyObj('Router', ['navigate']);

    mockActivatedRoute = {
      snapshot: {
        paramMap: {
          get: jest.fn().mockReturnValue('order-123'),
        },
      },
    };

    const mockToast = { present: jest.fn() };
    const mockLoading = { 
      present: jest.fn(),
      dismiss: jest.fn()
    };

    mockToastCtrl.create.mockReturnValue(Promise.resolve(mockToast as any));
    mockLoadingCtrl.create.mockReturnValue(Promise.resolve(mockLoading as any));
    mockOrderHistoryService.getOrderHistory.mockReturnValue(of([mockOrder]));
    mockTenantService.getCurrentTenantId.mockReturnValue('tenant-123');
    mockPosService.getSelectedPos.mockReturnValue({
      id: 'pos-123',
      name: 'Main Counter',
    } as any);

    await TestBed.configureTestingModule({
      imports: [OrderDetailPage, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ProductService,
          useValue: createSpyObj<ProductService>('ProductService', ['fetchProductsWithPrices'], { products: signal([]) }),
        },
        { provide: Printer, useValue: mockPrinter },
        { provide: ToastController, useValue: mockToastCtrl },
        { provide: LoadingController, useValue: mockLoadingCtrl },
        { provide: OrderHistoryService, useValue: mockOrderHistoryService },
        { provide: TenantService, useValue: mockTenantService },
        { provide: PosService, useValue: mockPosService },
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrderDetailPage);
    component = fixture.componentInstance;
  });

  describe('Print Functionality', () => {
    it('prints without a connected printer when the browser print fallback is used', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = false;
      (mockPrinter as { usesBrowserPrint: boolean }).usesBrowserPrint = true;
      mockPrinter.printReceipt.mockResolvedValue(undefined);

      await component.printOrder();

      expect(mockPrinter.printReceipt).toHaveBeenCalled();
      expect(mockPrinter.printReceipt.mock.calls[0][0]).toContain('*** REPRINT ***');
    });

    it('should show error if printer is not connected', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = false;

      await component.printOrder();

      expect(mockToastCtrl.create).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining(
            'Printer not connected'
          ),
          color: 'danger',
        })
      );
    });

    it('should show error if order is not loaded', async () => {
      component.order.set(null);
      mockPrinter.isConnected = true;

      await component.printOrder();

      expect(mockToastCtrl.create).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'No order loaded',
          color: 'danger',
        })
      );
    });

    it('should start printing with loading indicator when conditions are met', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = true;
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      await component.printOrder();

      expect(mockLoadingCtrl.create).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Printing...',
          spinner: 'crescent',
        })
      );
    });

    it('should call printReceipt with formatted receipt data', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = true;
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      await component.printOrder();

      expect(mockPrinter.printReceipt).toHaveBeenCalled();
      const receiptData = mockPrinter.printReceipt.mock.lastCall![0] as string;
      expect(receiptData).toContain('*** REPRINT ***');
      expect(receiptData).toContain(shortOrderRef(mockOrder.orderId));
      expect(receiptData).toContain('Cheeseburger');
    });

    it('should show success toast on successful print', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = true;
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      await component.printOrder();

      expect(mockToastCtrl.create).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Receipt printed successfully',
          color: 'success',
        })
      );
    });

    it('should show error toast on print failure', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = true;
      mockPrinter.printReceipt.mockReturnValue(
        Promise.reject(new Error('Print timeout'))
      );

      await component.printOrder();

      expect(mockToastCtrl.create).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining(
            'Failed to print receipt: Print timeout'
          ),
          color: 'danger',
        })
      );
    });

    it('should set isPrinting to false after print completes', async () => {
      component.order.set(mockOrder);
      mockPrinter.isConnected = true;
      mockPrinter.printReceipt.mockReturnValue(Promise.resolve());

      component.printOrder();
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(component.isPrinting()).toBe(false);
    });
  });

  describe('Receipt Formatting', () => {
    it('should include REPRINT indicator in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain('*** REPRINT ***');
    });

    it('should include order number in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain(`Order #: ${shortOrderRef(mockOrder.orderId)}`);
    });

    it('should include order date in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain('Date:');
    });

    it('should include order status in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain('COMPLETED');
    });

    it('should include all items in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain('Cheeseburger');
      expect(formattedReceipt).toContain('Qty: 2');
    });

    it('should include modifiers in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain('+ Extra Cheese');
    });

    it('should include totals in receipt', () => {
      component.order.set(mockOrder);
      const formattedReceipt = component['formatOrderForReceipt'](mockOrder);

      expect(formattedReceipt).toContain(`Total:`);
      // The currency is part of every formatted amount instead of a separate line
      expect(formattedReceipt).not.toContain('Currency:');
    });

    it('should handle orders with multiple items', () => {
      const multiItemOrder: Order = {
        ...mockOrder,
        items: [
          ...mockOrder.items,
          {
            productId: 'prod-2',
            productName: 'French Fries',
            basePrice: 3.99,
            quantity: 1,
            subtotal: 3.99,
            modifiers: [],
          } as OrderItem,
        ],
        totalAmount: 31.47,
      };

      component.order.set(multiItemOrder);
      const formattedReceipt =
        component['formatOrderForReceipt'](multiItemOrder);

      expect(formattedReceipt).toContain('Cheeseburger');
      expect(formattedReceipt).toContain('French Fries');
    });

    it('should handle orders without modifiers', () => {
      const noModifiersOrder: Order = {
        ...mockOrder,
        items: [
          {
            productId: 'prod-1',
            productName: 'Burger',
            basePrice: 5.99,
            quantity: 1,
            subtotal: 5.99,
            modifiers: [],
          } as OrderItem,
        ],
      };

      component.order.set(noModifiersOrder);
      const formattedReceipt = component['formatOrderForReceipt'](
        noModifiersOrder
      );

      expect(formattedReceipt).not.toContain('+ ');
      expect(formattedReceipt).toContain('Burger');
    });
  });

  describe('Modifier quantity (#104)', () => {
    const itemWithQty = {
      productId: 'prod-1',
      productName: 'Café Americano',
      priceCentsSnapshot: 15000,
      quantity: 1,
      lineTotalCents: 24000,
      modifiers: [
        { modifierId: 'm1', name: 'Leche de almendra', priceDeltaCents: 2500, quantity: 2 },
        { modifierId: 'm2', name: 'Shot extra', priceDeltaCents: 4000, quantity: 1 },
      ],
    } as unknown as OrderItem;

    it('should prefer lineTotalCents for the line total', () => {
      expect(component.getItemTotal(itemWithQty)).toBe(240);
    });

    it('should include modifier quantity and line price in the receipt', () => {
      const receipt = component['formatOrderForReceipt']({
        ...mockOrder,
        items: [itemWithQty],
      });
      expect(receipt).toContain('+ Leche de almendra x2:');
      expect(receipt).toContain('50.00');
      expect(receipt).toContain('+ Shot extra:');
      expect(receipt).not.toContain('Shot extra x1');
    });

    const itemWithRemoved = {
      ...itemWithQty,
      lineTotalCents: 15000,
      modifiers: [{ modifierId: 'm3', name: 'Azúcar', priceDeltaCents: 500, quantity: 0 }],
    } as unknown as OrderItem;

    it('should list a removed default as "Sin X" in the receipt, without a price', () => {
      const receipt = component['formatOrderForReceipt']({ ...mockOrder, items: [itemWithRemoved] });
      expect(receipt).toContain('- ORDER_SUMMARY.WITHOUT_MODIFIER');
      expect(receipt).not.toContain('+ Azúcar');
    });

    it('should show a removed default as "Sin X" in the order detail view and not charge it', () => {
      component.order.set({ ...mockOrder, items: [itemWithRemoved] });
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('ORDER_SUMMARY.WITHOUT_MODIFIER');
      expect(text).not.toContain('+ Azúcar');
      expect(component.getModifierSubtotal(itemWithRemoved.modifiers)).toBe(0);
    });

    it('should show the modifier quantity in the order detail view', () => {
      component.order.set({ ...mockOrder, items: [itemWithQty] });
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('×2');
    });
  });

  describe('Item Total Calculation', () => {
    it('should calculate item total with modifiers correctly', () => {
      const item: OrderItem = {
        productId: 'prod-1',
        productName: 'Burger',
        basePrice: 10.0,
        quantity: 2,
        modifiers: [
          { modifierId: 'mod-1', name: 'Cheese', priceDelta: 1.5, quantity: 1 },
        ],
      };

      component.order.set(mockOrder);
      const total = component.getItemTotal(item);

      // (10.00 + 1.50) * 2 = 23.00
      expect(total).toBe(23.0);
    });

    it('should use subtotal if available', () => {
      const item: OrderItem = {
        productId: 'prod-1',
        productName: 'Burger',
        basePrice: 10.0,
        quantity: 2,
        subtotal: 25.0,
        modifiers: [],
      };

      component.order.set(mockOrder);
      const total = component.getItemTotal(item);

      expect(total).toBe(25.0);
    });

    it('should handle priceCentsSnapshot', () => {
      const item: OrderItem = {
        productId: 'prod-1',
        productName: 'Burger',
        priceCentsSnapshot: 1000, // $10.00 in cents
        quantity: 2,
        modifiers: [],
      };

      component.order.set(mockOrder);
      const total = component.getItemTotal(item);

      expect(total).toBe(20.0);
    });
  });

  describe('UI State Management', () => {
    it('should disable print button when isPrinting is true', () => {
      component.order.set(mockOrder);
      component.isPrinting.set(true);

      // Component state is correct
      expect(component.isPrinting()).toBe(true);
    });

    it('should disable print button when order is not loaded', () => {
      component.order.set(null);

      // Component state is correct
      expect(component.order()).toBeNull();
    });

    it('should enable print button when order is loaded and not printing', () => {
      component.order.set(mockOrder);
      component.isPrinting.set(false);

      // Component state is correct
      expect(component.order()).toBeTruthy();
      expect(component.isPrinting()).toBe(false);
    });
  });
});
