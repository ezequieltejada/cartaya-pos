import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, LoadingController, ToastController } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { PosService } from '../../core/services/pos.service';
import { ProductService } from '../../core/services/product.service';
import { TenantService } from '../../core/services/tenant.service';
import { Order, OrderStatus } from '../../models/order.model';
import { OrderHistoryService } from '../../services/order-history.service';
import { Printer } from '../../services/printer';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { OrderDetailPage } from './order-detail.page';

describe('OrderDetailPage - status lifecycle, payment and notes', () => {
  let fixture: ComponentFixture<OrderDetailPage>;
  let component: OrderDetailPage;
  let history: SpyObj<OrderHistoryService>;
  let alertCtrl: SpyObj<AlertController>;
  let alert: { present: jest.Mock; onDidDismiss: jest.Mock };
  let printer: SpyObj<Printer>;
  let toastCtrl: SpyObj<ToastController>;

  const orderWith = (overrides: Partial<Order> = {}): Order => ({
    id: 'order-1',
    orderId: 'order-1',
    items: [
      {
        productId: 'prod-1',
        productName: 'Burger',
        quantity: 1,
        priceCentsSnapshot: 1000,
        lineTotalCents: 1000,
        note: 'no onions',
        modifiers: [],
      },
    ],
    totalAmount: 16.5,
    currency: 'USD',
    createdAt: '2024-11-13T12:00:00Z',
    status: 'received',
    orderType: 'dine_in',
    tableLabel: '12',
    customerName: 'Ana',
    payment: { method: 'cash', amountTenderedCents: 2000, changeCents: 350 },
    ...overrides,
  });

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const buttons = (): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.bar ion-button')).map((b) =>
      Array.from(b.classList).find((c) => c.startsWith('bar__')) ?? ''
    );

  async function setup(order: Order): Promise<void> {
    history = createSpyObj('OrderHistoryService', ['getOrderHistory', 'updateOrderStatus']);
    history.getOrderHistory.mockReturnValue(of([order]));
    printer = createSpyObj('Printer', ['printReceipt']);
    printer.isConnected = true;
    toastCtrl = createSpyObj('ToastController', ['create']);
    toastCtrl.create.mockReturnValue(Promise.resolve({ present: jest.fn() } as any));
    alert = { present: jest.fn().mockResolvedValue(undefined), onDidDismiss: jest.fn() };
    alertCtrl = createSpyObj('AlertController', ['create']);
    alertCtrl.create.mockResolvedValue(alert as any);

    await TestBed.configureTestingModule({
      imports: [OrderDetailPage, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ProductService, useValue: createSpyObj('ProductService', ['fetchProductsWithPrices'], { products: signal([]) }) },
        { provide: Printer, useValue: printer },
        { provide: ToastController, useValue: toastCtrl },
        { provide: AlertController, useValue: alertCtrl },
        { provide: LoadingController, useValue: createSpyObj('LoadingController', ['create']) },
        { provide: OrderHistoryService, useValue: history },
        { provide: TenantService, useValue: { getCurrentTenantId: () => 'tenant-1' } },
        { provide: PosService, useValue: { getSelectedPos: () => ({ id: 'pos-1' }) } },
        { provide: Router, useValue: createSpyObj('Router', ['navigate']) },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'order-1' } } } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrderDetailPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();
  }

  describe('allowed status buttons', () => {
    const cases: Array<[OrderStatus, string[]]> = [
      ['received', ['bar__next', 'bar__cancel', 'bar__print']],
      ['preparing', ['bar__next', 'bar__cancel', 'bar__print']],
      ['ready', ['bar__next', 'bar__print']],
      ['completed', ['bar__print']],
      ['cancelled', ['bar__print']],
    ];

    cases.forEach(([status, expected]) => {
      it(`shows ${expected.join(', ')} for a ${status} order`, async () => {
        await setup(orderWith({ status }));
        expect(buttons()).toEqual(expected);
      });
    });

    it('labels the next-step button Start preparing / Mark ready / Complete', async () => {
      await setup(orderWith({ status: 'received' }));
      expect(component.nextStatus()).toBe('preparing');
      expect(component.nextActionKey('preparing')).toBe('ORDER_DETAIL.ACTIONS.PREPARING');
      component.order.set(orderWith({ status: 'preparing' }));
      expect(component.nextStatus()).toBe('ready');
      component.order.set(orderWith({ status: 'ready' }));
      expect(component.nextStatus()).toBe('completed');
    });
  });

  describe('advancing the status', () => {
    it('PATCHes the next status and keeps the product names', async () => {
      await setup(orderWith({ status: 'received' }));
      history.updateOrderStatus.mockReturnValue(
        of(orderWith({ status: 'preparing', items: [{ productId: 'prod-1', quantity: 1, modifiers: [] }] }))
      );

      await component.advanceStatus();

      expect(history.updateOrderStatus).toHaveBeenCalledWith('tenant-1', 'pos-1', 'order-1', 'preparing', undefined);
      expect(component.order()?.status).toBe('preparing');
      expect(component.order()?.items[0].productName).toBe('Burger');
    });

    it('shows the translated error when the API refuses the transition', async () => {
      await setup(orderWith({ status: 'received' }));
      history.updateOrderStatus.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'INVALID_STATUS_TRANSITION' } }))
      );

      await component.advanceStatus();

      expect(component.order()?.status).toBe('received');
      expect(toastCtrl.create).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'API_ERRORS.INVALID_STATUS_TRANSITION' })
      );
    });
  });

  describe('cancelling', () => {
    it('asks for a reason and sends it with the cancelled status', async () => {
      await setup(orderWith({ status: 'preparing' }));
      alert.onDidDismiss.mockResolvedValue({ role: 'destructive', data: { values: { reason: '  Customer left ' } } });
      history.updateOrderStatus.mockReturnValue(of(orderWith({ status: 'cancelled', cancelReason: 'Customer left' })));

      await component.cancelOrder();

      expect(history.updateOrderStatus).toHaveBeenCalledWith('tenant-1', 'pos-1', 'order-1', 'cancelled', 'Customer left');
      expect(component.order()?.status).toBe('cancelled');
    });

    it('does not cancel when the prompt is dismissed', async () => {
      await setup(orderWith({ status: 'received' }));
      alert.onDidDismiss.mockResolvedValue({ role: 'cancel' });

      await component.cancelOrder();

      expect(history.updateOrderStatus).not.toHaveBeenCalled();
    });

    it('keeps the prompt open while the reason is blank or over 140 characters', async () => {
      await setup(orderWith({ status: 'received' }));
      alert.onDidDismiss.mockResolvedValue({ role: 'cancel' });
      await component.cancelOrder();

      const config = alertCtrl.create.mock.calls[0][0] as any;
      const confirm = config.buttons.find((b: any) => b.role === 'destructive');
      expect(config.inputs[0].attributes.maxlength).toBe(140);
      expect(confirm.handler({ reason: '' })).toBe(false);
      expect(confirm.handler({ reason: '   ' })).toBe(false);
      expect(confirm.handler({ reason: 'a'.repeat(141) })).toBe(false);
      expect(confirm.handler({ reason: 'Out of stock' })).toBe(true);
    });

    it('cannot be started from ready, completed or cancelled', async () => {
      for (const status of ['ready', 'completed', 'cancelled'] as OrderStatus[]) {
        TestBed.resetTestingModule();
        await setup(orderWith({ status }));
        await component.cancelOrder();
        expect(alertCtrl.create).not.toHaveBeenCalled();
      }
    });
  });

  describe('details shown', () => {
    it('shows type, table, customer, payment, change and item notes', async () => {
      await setup(orderWith());
      const text: string = fixture.nativeElement.textContent;

      expect(fixture.nativeElement.querySelector('.order-type')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.order-table').textContent).toContain('12');
      expect(fixture.nativeElement.querySelector('.order-customer').textContent).toContain('Ana');
      expect(fixture.nativeElement.querySelector('.payment-method').textContent).toContain('ORDER_DETAIL.PAYMENT_CASH');
      expect(fixture.nativeElement.querySelector('.payment-tendered').textContent).toContain('20.00');
      expect(fixture.nativeElement.querySelector('.payment-change').textContent).toContain('3.50');
      expect(text).toContain('no onions');
    });

    it('shows the cancel reason of a cancelled order', async () => {
      await setup(orderWith({ status: 'cancelled', cancelReason: 'Customer left' }));
      expect(fixture.nativeElement.querySelector('.order-cancel-reason').textContent).toContain('Customer left');
    });

    it('shows "not recorded" for orders created without payment info', async () => {
      await setup(orderWith({ payment: { method: null, amountTenderedCents: null, changeCents: null } }));
      expect(fixture.nativeElement.querySelector('.payment-method').textContent).toContain('ORDER_DETAIL.NO_PAYMENT');
      expect(fixture.nativeElement.querySelector('.payment-tendered')).toBeNull();
    });
  });

  describe('reprinted receipt', () => {
    it('prints order info, item notes, payment method, tendered and change', async () => {
      await setup(orderWith());
      const receipt: string = (component as any).formatOrderForReceipt(component.order());

      expect(receipt).toContain('Type: Dine in');
      expect(receipt).toContain('Table: 12');
      expect(receipt).toContain('Customer: Ana');
      expect(receipt).toContain('Note: no onions');
      expect(receipt).toContain('Payment: Cash');
      expect(receipt).toContain('Tendered: ');
      expect(receipt).toContain('Change: ');
    });
  });
});
