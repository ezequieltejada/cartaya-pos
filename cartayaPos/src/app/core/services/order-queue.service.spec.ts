import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { OrderItem } from '../../models/order.model';
import { Modifier } from '../models/modifier.model';
import { Product } from '../models/product.model';
import { ModifierService } from './modifier.service';
import { NetworkService } from './network.service';
import { OrderPayload, OrderQueueService } from './order-queue.service';
import { OrderService } from './order.service';
import { ProductService } from './product.service';
import { SettingsService } from './settings.service';
import { StorageService } from './storage.service';

const ORDER_URL = `${environment.apiUrl}/api/tenants/tenant-456/pos/pos-123/orders`;

/** Lets pending IndexedDB / promise work finish. */
const settle = (ms = 20) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function createMockOrderPayload(): OrderPayload {
  return {
    items: [{ productId: 'prod-123', quantity: 2, modifiers: [{ modifierId: 'mod-456', quantity: 1 }] }],
    totalAmount: 100,
    currency: 'USD',
  };
}

describe('OrderQueueService', () => {
  let service: OrderQueueService;
  let httpMock: HttpTestingController;
  let networkService: SpyObj<NetworkService>;
  let scheduleRetrySpy: jest.SpyInstance;
  let originalScheduleRetry: (...args: unknown[]) => void;
  /** Lazy on purpose: the cold-start tests need OrderService NOT to exist before the call under test. */
  const cart = () => TestBed.inject(OrderService);
  let storageSpy: SpyObj<StorageService>;
  let productSpy: SpyObj<ProductService>;
  let modifierSpy: SpyObj<ModifierService>;
  let catalog: Product[];
  let catalogModifiers: Record<string, Modifier[]>;

  /** Waits for the IndexedDB connection the constructor opens asynchronously. */
  async function waitForDb(): Promise<void> {
    const internals = service as unknown as { db: unknown };
    for (let i = 0; i < 100 && !internals.db; i++) {
      await settle(10);
    }
    // IndexedDB should open
    expect(internals.db).toBeTruthy();
    // The constructor also loads the persisted queue once the DB is open
    await settle(50);
  }

  /** Puts a queue entry into a given state without going through ten failed syncs. */
  async function seed(queueId: string, updates: Record<string, unknown>): Promise<void> {
    await (service as unknown as { updateOrder: (id: string, u: Record<string, unknown>) => Promise<void> })
      .updateOrder(queueId, updates);
  }

  /**
   * Runs a retry that needs one HTTP round trip: the service reads the queue
   * entry first, so give it a moment to issue the request before answering.
   */
  async function answerOrderRequest(
    action: Promise<unknown>,
    respond: (req: TestRequest) => void
  ): Promise<void> {
    respond(await nextOrderRequest());
    await action;
  }

  /** Waits (up to 2s) for the next order POST to reach the HTTP backend. */
  async function nextOrderRequest(): Promise<TestRequest> {
    for (let i = 0; i < 200; i++) {
      const [req] = httpMock.match(ORDER_URL);
      if (req) {
        return req;
      }
      await settle(10);
    }
    throw new Error('No order request was sent');
  }

  // Real IndexedDB writes can be slow on some browsers/CI machines
  jest.setTimeout(20000);

  beforeEach(async () => {
    // Real IndexedDB writes can be slow on some browsers/CI machines
    const networkServiceSpy = createSpyObj<NetworkService>('NetworkService', ['getIsOnline']);
    networkServiceSpy.getIsOnline.mockReturnValue(true);

    storageSpy = createSpyObj<StorageService>('StorageService', ['get', 'set', 'remove']);
    storageSpy.get.mockResolvedValue(null);
    storageSpy.set.mockResolvedValue(undefined);
    storageSpy.remove.mockResolvedValue(undefined);
    const settingsSpy = createSpyObj<SettingsService>('SettingsService', ['getCurrentCurrency']);
    settingsSpy.getCurrentCurrency.mockReturnValue('USD');

    // Current catalog the cart lines are rebuilt from (names/prices differ from anything in the queue)
    catalog = [
      { id: 'prod-A', name: 'Burger Now', defaultPrice: { id: 'p-a', amount: 7.5, currency: 'USD' } },
      { id: 'prod-B', name: 'Fries Now', defaultPrice: { id: 'p-b', amount: 3, currency: 'USD' } },
    ] as Product[];
    catalogModifiers = {
      'prod-A': [{ id: 'mod-bad', name: 'Bad', priceDelta: 1, includedQuantity: 0 }] as Modifier[],
      'prod-B': [{ id: 'mod-ok', name: 'Ketchup', priceDelta: 0.5, includedQuantity: 1 }] as Modifier[],
    };
    productSpy = createSpyObj<ProductService>('ProductService', ['fetchProductsWithPrices'], {
      products: signal(catalog),
    });
    productSpy.fetchProductsWithPrices.mockImplementation(() => of(catalog));
    modifierSpy = createSpyObj<ModifierService>('ModifierService', ['fetchProductModifiers', 'fetchProductModifiersOrThrow']);
    modifierSpy.fetchProductModifiersOrThrow.mockImplementation((_t: string, productId: string) =>
      of(catalogModifiers[productId] ?? [])
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: ProductService, useValue: productSpy },
        { provide: ModifierService, useValue: modifierSpy },
        { provide: StorageService, useValue: storageSpy },
        { provide: SettingsService, useValue: settingsSpy },
        provideHttpClient(),
        provideHttpClientTesting(),
        OrderQueueService,
        { provide: NetworkService, useValue: networkServiceSpy },
      ],
    });

    service = TestBed.inject(OrderQueueService);
    httpMock = TestBed.inject(HttpTestingController);
    networkService = TestBed.inject(NetworkService) as SpyObj<NetworkService>;

    // Backoff timers would fire real requests after the test finished
    const serviceInternals = service as unknown as { scheduleRetry: (...args: unknown[]) => void };
    originalScheduleRetry = serviceInternals.scheduleRetry.bind(service);
    scheduleRetrySpy = jest.spyOn(serviceInternals, 'scheduleRetry').mockImplementation();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();

    await waitForDb();
    await service.clearQueue();
  });

  afterEach(async () => {
    httpMock.verify();
    await service.clearQueue().catch(() => undefined);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('Initialization', () => {
    it('should start with an empty queue and zeroed counters', () => {
      expect(service.queuedOrders().length).toBe(0);
      expect(service.totalQueueSize()).toBe(0);
      expect(service.pendingCount()).toBe(0);
      expect(service.outOfSyncCount()).toBe(0);
    });
  });

  describe('enqueue()', () => {
    it('should add the order to the queue', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      expect(queueId).toBeTruthy();
      expect(service.queuedOrders().length).toBe(1);
      expect(service.totalQueueSize()).toBe(1);
    });

    it('should create the queue entry with the correct structure', async () => {
      const metadata = { orderNumber: 'ORD-001', total: 100 };
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456', metadata);

      const entry = service.getQueueEntry(queueId);
      expect(entry?.orderId).toBeNull();
      expect(entry?.posId).toBe('pos-123');
      expect(entry?.tenantId).toBe('tenant-456');
      expect(entry?.status).toBe('pending');
      expect(entry?.retryCount).toBe(0);
      expect(entry?.maxRetries).toBe(10);
      expect(entry?.metadata?.orderNumber).toBe('ORD-001');
    });

    it('should increment the pending count', async () => {
      await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      expect(service.pendingCount()).toBe(1);
    });

    it('should generate unique queue IDs', async () => {
      const payload = createMockOrderPayload();
      const ids = await Promise.all([
        service.enqueue(payload, 'pos-123', 'tenant-456'),
        service.enqueue(payload, 'pos-123', 'tenant-456'),
        service.enqueue(payload, 'pos-123', 'tenant-456'),
      ]);

      expect(new Set(ids).size).toBe(3);
    });
  });

  describe('payment, notes and order details', () => {
    const richPayload = (): OrderPayload => ({
      items: [{ productId: 'prod-123', quantity: 1, note: 'no onions', modifiers: [] }],
      totalAmount: 16.5,
      currency: 'USD',
      orderType: 'dine_in',
      tableLabel: '12',
      customerName: 'Ana',
      payment: { method: 'cash', amountTenderedCents: 2000 },
    });

    it('keeps the new fields in the queued entry', async () => {
      const queueId = await service.enqueue(richPayload(), 'pos-123', 'tenant-456');

      expect(service.getQueueEntry(queueId)?.payload).toEqual(richPayload());
    });

    it('resends payment, notes, type, table and customer on retry', async () => {
      const queueId = await service.enqueue(richPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      const req = await nextOrderRequest();
      expect(req.request.body).toEqual(richPayload());
      req.flush({ orderId: 'order-1' });
      await retry;
    });

    it('does not retry a PAYMENT_INSUFFICIENT order: it is rejected with its code', async () => {
      const queueId = await service.enqueue(richPayload(), 'pos-123', 'tenant-456');

      await answerOrderRequest(service.retryOne(queueId), (req) =>
        req.flush({ code: 'PAYMENT_INSUFFICIENT' }, { status: 400, statusText: 'Bad Request' })
      );

      const entry = service.getQueueEntry(queueId);
      expect(entry?.status).toBe('rejected');
      expect(entry?.rejection?.code).toBe('PAYMENT_INSUFFICIENT');
    });

    it('moves a rejected order back to the cart with its line notes', async () => {
      const queueId = await service.enqueue(
        {
          items: [{ productId: 'prod-B', quantity: 1, note: 'extra hot', modifiers: [] }],
          totalAmount: 3,
          currency: 'USD',
        },
        'pos-123',
        'tenant-456'
      );
      await seed(queueId, {
        status: 'rejected',
        rejection: { httpStatus: 400, code: 'VALIDATION_ERROR', params: {}, rejectedAt: new Date().toISOString() },
      });

      await expect(service.moveRejectedOrderToCart(queueId)).resolves.toBe('moved');

      expect(cart().orderItems()[0].note).toBe('extra hot');
    });
  });

  describe('getQueueEntry()', () => {
    it('should return the entry by ID', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      expect(service.getQueueEntry(queueId)?.id).toBe(queueId);
    });

    it('should return undefined for a non-existent ID', () => {
      expect(service.getQueueEntry('non-existent-id')).toBeUndefined();
    });
  });

  describe('remove()', () => {
    it('should remove the order from the queue and decrement the pending count', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      expect(service.pendingCount()).toBe(1);

      await service.remove(queueId);

      expect(service.queuedOrders().length).toBe(0);
      expect(service.getQueueEntry(queueId)).toBeUndefined();
      expect(service.pendingCount()).toBe(0);
    });
  });

  describe('clearQueue()', () => {
    it('should remove all orders and reset every computed signal', async () => {
      const payload = createMockOrderPayload();
      await Promise.all([
        service.enqueue(payload, 'pos-123', 'tenant-456'),
        service.enqueue(payload, 'pos-123', 'tenant-456'),
        service.enqueue(payload, 'pos-123', 'tenant-456'),
      ]);
      expect(service.queuedOrders().length).toBe(3);

      await service.clearQueue();

      expect(service.queuedOrders().length).toBe(0);
      expect(service.pendingCount()).toBe(0);
      expect(service.outOfSyncCount()).toBe(0);
      expect(service.totalQueueSize()).toBe(0);
    });
  });

  describe('retryOne()', () => {
    it('should remove the order from the queue on successful sync', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) => {
        expect(req.request.method).toBe('POST');
        req.flush({ orderId: 'order-123' });
      });

      expect(await retry).toBe(true);
      expect(service.getQueueEntry(queueId)).toBeUndefined();
      expect(service.queuedOrders().length).toBe(0);
    });

    it('should increment the retry count and keep the order pending on failure', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) => req.error(new ProgressEvent('error')));

      expect(await retry).toBe(false);
      const entry = service.getQueueEntry(queueId);
      expect(entry?.retryCount).toBe(1);
      expect(entry?.status).toBe('pending');
      expect(scheduleRetrySpy).toHaveBeenCalledWith(queueId, 1);
    });

    it('should update lastAttemptAt', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      const before = Date.now();

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) => req.error(new ProgressEvent('error')));

      const entry = service.getQueueEntry(queueId);
      expect(new Date(entry?.lastAttemptAt ?? '').getTime()).toBeGreaterThanOrEqual(before);
    });

    it('should store the error code and params instead of English text', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) =>
        req.flush(
          { code: 'CURRENCY_MISMATCH', message: 'English text', params: { expected: 'EUR' } },
          { status: 422, statusText: 'Unprocessable Entity' }
        )
      );

      const entry = service.getQueueEntry(queueId);
      expect(entry?.errorCode).toBe('CURRENCY_MISMATCH');
      expect(entry?.errorParams).toEqual({ expected: 'EUR' });
      expect(entry?.error).toBeNull();
    });

    it('should store SERVER_UNREACHABLE when there is no response', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) => req.error(new ProgressEvent('error')));

      expect(service.getQueueEntry(queueId)?.errorCode).toBe('SERVER_UNREACHABLE');
    });

    it('should mark the order out-of-sync on 401 without scheduling a retry', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) =>
        req.flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' })
      );

      const entry = service.getQueueEntry(queueId);
      expect(entry?.status).toBe('out-of-sync');
      expect(entry?.errorCode).toBe('SESSION_EXPIRED');
      expect(scheduleRetrySpy).not.toHaveBeenCalled();
    });

    it('should mark the order out-of-sync after the maximum number of retries', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      await seed(queueId, { retryCount: 9 });

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) => req.error(new ProgressEvent('error')));

      const entry = service.getQueueEntry(queueId);
      expect(entry?.retryCount).toBe(10);
      expect(entry?.status).toBe('out-of-sync');
      expect(service.outOfSyncCount()).toBe(1);
    });

    it('should reject when the queue entry does not exist', async () => {
      await expect(service.retryOne('non-existent-id')).rejects.toThrow(/not found/);
    });
  });

  describe('scheduleRetry()', () => {
    it('should retry with exponential backoff without blocking', () => {
      scheduleRetrySpy.mockImplementation(originalScheduleRetry);
      jest.useFakeTimers();
      try {
        const retryOne = jest.spyOn(service, 'retryOne').mockReturnValue(Promise.resolve(true));

        (service as unknown as { scheduleRetry: (id: string, n: number) => void }).scheduleRetry('q-1', 3);

        jest.advanceTimersByTime(3999); // 1000 * 2^(3-1) = 4000ms
        expect(retryOne).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(retryOne).toHaveBeenCalledWith('q-1');
      } finally {
        jest.useRealTimers();
      }
    });

    it('should cap the delay at 16 seconds', () => {
      scheduleRetrySpy.mockImplementation(originalScheduleRetry);
      jest.useFakeTimers();
      try {
        const retryOne = jest.spyOn(service, 'retryOne').mockReturnValue(Promise.resolve(true));

        (service as unknown as { scheduleRetry: (id: string, n: number) => void }).scheduleRetry('q-1', 9);

        jest.advanceTimersByTime(16000);
        expect(retryOne).toHaveBeenCalledWith('q-1');
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('processQueue() / retryAll()', () => {
    /** Answers the sequential order requests one by one. */
    async function answerAll(
      action: Promise<unknown>,
      responses: Array<(req: TestRequest) => void>
    ): Promise<void> {
      for (const respond of responses) {
        respond(await nextOrderRequest());
      }
      await action;
    }

    it('should return an empty result when offline', async () => {
      networkService.getIsOnline.mockReturnValue(false);

      const result = await service.processQueue();

      expect(result).toEqual(expect.objectContaining({ total: 0, successful: 0, failed: 0 }));
    });

    it('should process all pending orders', async () => {
      const payload = createMockOrderPayload();
      await service.enqueue(payload, 'pos-123', 'tenant-456');
      await service.enqueue(payload, 'pos-123', 'tenant-456');

      const processing = service.processQueue();
      await answerAll(processing, [
        (req) => req.flush({ orderId: 'order-1' }),
        (req) => req.flush({ orderId: 'order-2' }),
      ]);

      const result = await processing;
      expect(result.total).toBe(2);
      expect(result.successful).toBe(2);
      expect(result.failed).toBe(0);
      expect(service.queuedOrders().length).toBe(0);
    });

    it('should track failures in the result', async () => {
      const payload = createMockOrderPayload();
      await service.enqueue(payload, 'pos-123', 'tenant-456');
      await service.enqueue(payload, 'pos-123', 'tenant-456');

      const processing = service.processQueue();
      await answerAll(processing, [
        (req) => req.error(new ProgressEvent('error')),
        (req) => req.flush({ orderId: 'order-2' }),
      ]);

      const result = await processing;
      expect(result.total).toBe(2);
      expect(result.successful).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.errors.length).toBe(0); // Scheduled retries don't add to errors
    });

    it('should retry all queued orders', async () => {
      const payload = createMockOrderPayload();
      await service.enqueue(payload, 'pos-123', 'tenant-456');
      await service.enqueue(payload, 'pos-123', 'tenant-456');

      const retrying = service.retryAll();
      await answerAll(retrying, [
        (req) => req.flush({ orderId: 'order-1' }),
        (req) => req.flush({ orderId: 'order-2' }),
      ]);

      const result = await retrying;
      expect(result.total).toBe(2);
      expect(result.successful).toBe(2);
      expect(service.queuedOrders().length).toBe(0);
    });

    it('should reset out-of-sync orders (and their error) before retrying', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      await seed(queueId, { status: 'out-of-sync', retryCount: 10, errorCode: 'SERVER_UNREACHABLE' });
      expect(service.getQueueEntry(queueId)?.status).toBe('out-of-sync');
      expect(service.getQueueEntry(queueId)?.errorCode).toBe('SERVER_UNREACHABLE');

      const retrying = service.retryAll();
      await answerAll(retrying, [(req) => req.flush({ orderId: 'order-123' })]);

      await retrying;
      expect(service.getQueueEntry(queueId)).toBeUndefined(); // Removed after successful sync
    });
  });

  describe('Computed Signals', () => {
    it('should update totalQueueSize accurately', async () => {
      const payload = createMockOrderPayload();
      await service.enqueue(payload, 'pos-123', 'tenant-456');
      expect(service.totalQueueSize()).toBe(1);

      await service.enqueue(payload, 'pos-123', 'tenant-456');
      expect(service.totalQueueSize()).toBe(2);
    });

    it('should update outOfSyncCount when orders are marked out-of-sync', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      expect(service.outOfSyncCount()).toBe(0);

      await seed(queueId, { status: 'out-of-sync', retryCount: 10 });

      expect(service.outOfSyncCount()).toBe(1);
      expect(service.pendingCount()).toBe(0);
    });
  });

  // ===== Client-error (non-retryable) handling =====

  describe('Idempotency-Key', () => {
    const KEY = 'Idempotency-Key';

    it('makes one key when the order is queued and keeps the key it was given', async () => {
      const made = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      expect(service.getQueueEntry(made)?.idempotencyKey).toMatch(/^[\x21-\x7e]{1,255}$/);

      const given = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456', undefined, 'key-from-first-send');
      expect(service.getQueueEntry(given)?.idempotencyKey).toBe('key-from-first-send');
    });

    it('sends the same key on every resend of an order', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      const key = service.getQueueEntry(queueId)?.idempotencyKey;

      const first = service.retryOne(queueId);
      let sent = '';
      await answerOrderRequest(first, (req) => {
        sent = req.request.headers.get(KEY) ?? '';
        req.error(new ProgressEvent('error'));
      });
      const second = service.retryOne(queueId);
      await answerOrderRequest(second, (req) => {
        expect(req.request.headers.get(KEY)).toBe(key);
        req.flush({ orderId: 'order-1' });
      });

      expect(sent).toBe(key);
      expect(service.getQueueEntry(queueId)).toBeUndefined();
    });

    it('survives a reload of the stored queue', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456', undefined, 'persisted-key');

      (service as unknown as { _queuedOrders: { set: (v: unknown[]) => void } })._queuedOrders.set([]);
      await (service as unknown as { loadQueue: () => Promise<void> }).loadQueue();

      expect(service.getQueueEntry(queueId)?.idempotencyKey).toBe('persisted-key');
    });

    it('gives an entry queued before keys existed one key, stored and reused', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      await seed(queueId, { idempotencyKey: undefined });

      const first = service.retryOne(queueId);
      let sent = '';
      await answerOrderRequest(first, (req) => {
        sent = req.request.headers.get(KEY) ?? '';
        req.error(new ProgressEvent('error'));
      });
      expect(sent).not.toBe('');
      expect(service.getQueueEntry(queueId)?.idempotencyKey).toBe(sent);

      const second = service.retryOne(queueId);
      await answerOrderRequest(second, (req) => {
        expect(req.request.headers.get(KEY)).toBe(sent);
        req.flush({ orderId: 'order-1' });
      });
    });

    it('treats 200 with Idempotent-Replayed as success and removes the order', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) =>
        req.flush({ orderId: 'order-1' }, { status: 200, statusText: 'OK', headers: { 'Idempotent-Replayed': 'true' } })
      );

      expect(await retry).toBe(true);
      expect(service.getQueueEntry(queueId)).toBeUndefined();
    });

    it('does not retry a 409 IDEMPOTENCY_KEY_REUSED: it is rejected with its code', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) =>
        req.flush({ code: 'IDEMPOTENCY_KEY_REUSED' }, { status: 409, statusText: 'Conflict' })
      );

      expect(await retry).toBe(false);
      const entry = service.getQueueEntry(queueId);
      expect(entry?.status).toBe('rejected');
      expect(entry?.rejection?.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(scheduleRetrySpy).not.toHaveBeenCalled();
      expect(await service.processQueue()).toEqual({ total: 0, successful: 0, failed: 0, errors: [] });
    });
  });

  describe('retryOne() retry classification', () => {
    const NON_RETRYABLE = [400, 404, 409, 422];
    const RETRYABLE = [408, 429, 500, 503];

    async function failWith(queueId: string, status: number, body: Record<string, unknown> | string = { code: 'MODIFIER_INACTIVE', params: { modifierId: 'mod-456' } }) {
      const retry = service.retryOne(queueId);
      await answerOrderRequest(retry, (req) =>
        status === 0
          ? req.error(new ProgressEvent('error'))
          : req.flush(body, { status, statusText: 'error' })
      );
      return retry;
    }

    NON_RETRYABLE.forEach((status) => {
      it(`marks the order rejected on HTTP ${status} without incrementing retryCount or scheduling a retry`, async () => {
        const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
        await seed(queueId, { retryCount: 2 });
        const before = Date.now();

        expect(await failWith(queueId, status)).toBe(false);

        const entry = service.getQueueEntry(queueId);
        expect(entry?.status).toBe('rejected');
        expect(entry?.retryCount).toBe(2);
        expect(scheduleRetrySpy).not.toHaveBeenCalled();
        expect(entry?.rejection?.httpStatus).toBe(status);
        expect(entry?.rejection?.code).toBe('MODIFIER_INACTIVE');
        expect(entry?.rejection?.params).toEqual({ modifierId: 'mod-456' });
        expect(new Date(entry?.rejection?.rejectedAt ?? '').getTime()).toBeGreaterThanOrEqual(before);
        expect(new Date(entry?.lastAttemptAt ?? '').getTime()).toBeGreaterThanOrEqual(before);
      });
    });

    it('stores UNKNOWN_ERROR as the rejection code when the 4xx body has no known code', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      await failWith(queueId, 400, 'not json');

      const entry = service.getQueueEntry(queueId);
      expect(entry?.status).toBe('rejected');
      expect(entry?.rejection?.httpStatus).toBe(400);
      expect(entry?.rejection?.code).toBe('UNKNOWN_ERROR');
    });

    it('persists the rejected status in IndexedDB', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      await failWith(queueId, 422);

      const db = (service as unknown as { db: { get: (s: string, k: string) => Promise<{ status: string }> } }).db;
      expect((await db.get('order-queue', queueId)).status).toBe('rejected');
    });

    RETRYABLE.concat([0]).forEach((status) => {
      it(`keeps retrying with backoff on HTTP ${status}`, async () => {
        const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

        await failWith(queueId, status, {});

        const entry = service.getQueueEntry(queueId);
        expect(entry?.status).toBe('pending');
        expect(entry?.retryCount).toBe(1);
        expect(entry?.rejection).toBeUndefined();
        expect(scheduleRetrySpy).toHaveBeenCalledWith(queueId, 1);
      });

      it(`becomes out-of-sync after the maximum retries on HTTP ${status}`, async () => {
        const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
        await seed(queueId, { retryCount: 9 });

        await failWith(queueId, status, {});

        const entry = service.getQueueEntry(queueId);
        expect(entry?.status).toBe('out-of-sync');
        expect(entry?.retryCount).toBe(10);
        expect(entry?.rejection).toBeUndefined();
      });
    });

    it('keeps the current 401 behaviour: out-of-sync, retryCount+1, SESSION_EXPIRED, no retry, not rejected', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      await failWith(queueId, 401, { code: 'SESSION_EXPIRED' });

      const entry = service.getQueueEntry(queueId);
      expect(entry?.status).toBe('out-of-sync');
      expect(entry?.retryCount).toBe(1);
      expect(entry?.errorCode).toBe('SESSION_EXPIRED');
      expect(entry?.rejection).toBeUndefined();
      expect(scheduleRetrySpy).not.toHaveBeenCalled();
    });
  });

  describe('rejected orders are never re-sent', () => {
    async function seedRejected(): Promise<string> {
      const id = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      await seed(id, {
        status: 'rejected',
        retryCount: 1,
        rejection: { httpStatus: 422, code: 'MODIFIER_INACTIVE', params: { modifierId: 'mod-456' }, rejectedAt: new Date().toISOString() },
      });
      return id;
    }

    it('processQueue() sends the pending order but not the rejected one', async () => {
      const rejectedId = await seedRejected();
      await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const processing = service.processQueue();
      (await nextOrderRequest()).flush({ orderId: 'order-1' });
      const result = await processing;
      await settle();

      expect(httpMock.match(ORDER_URL).length).toBe(0);
      expect(result.total).toBe(1);
      expect(result.successful).toBe(1);
      expect(service.getQueueEntry(rejectedId)?.status).toBe('rejected');
      expect(service.getQueueEntry(rejectedId)?.retryCount).toBe(1);
    });

    it('retryAll() does not reset or resend the rejected order', async () => {
      const rejectedId = await seedRejected();
      await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      const retrying = service.retryAll();
      (await nextOrderRequest()).flush({ orderId: 'order-1' });
      const result = await retrying;
      await settle();

      expect(httpMock.match(ORDER_URL).length).toBe(0);
      expect(result.total).toBe(1);
      const entry = service.getQueueEntry(rejectedId);
      expect(entry?.status).toBe('rejected');
      expect(entry?.rejection?.code).toBe('MODIFIER_INACTIVE');
    });

    it('processQueue() sends nothing when only rejected orders are queued', async () => {
      await seedRejected();

      const result = await service.processQueue();
      await settle();

      expect(httpMock.match(ORDER_URL).length).toBe(0);
      expect(result.total).toBe(0);
    });

    it('does not count rejected orders as pending', async () => {
      await seedRejected();

      expect(service.pendingCount()).toBe(0);
    });
  });

  describe('migration of legacy out-of-sync orders on load', () => {
    type Internals = {
      db: { put: (store: string, value: unknown) => Promise<unknown>; get: (store: string, key: string) => Promise<{ status: string; rejection?: unknown }> };
      loadQueue: () => Promise<void>;
    };

    /** Writes a legacy-shaped entry straight into IndexedDB and reloads the queue like app start does. */
    async function loadLegacy(updates: Record<string, unknown>): Promise<string> {
      const internals = service as unknown as Internals;
      const id = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      const stored = await internals.db.get('order-queue', id);
      await internals.db.put('order-queue', { ...stored, ...updates });
      await internals.loadQueue();
      return id;
    }

    const MIGRATED = [
      'MODIFIER_INACTIVE', 'MODIFIER_NOT_ATTACHED', 'MODIFIER_NOT_FOUND', 'PRODUCT_NOT_FOUND',
      'PRODUCT_INACTIVE', 'POS_NOT_FOUND', 'CURRENCY_MISMATCH', 'TOTAL_MISMATCH', 'VALIDATION_ERROR', 'INSUFFICIENT_STOCK',
    ];
    const KEPT = ['UNKNOWN_ERROR', 'SERVER_UNREACHABLE', 'SESSION_EXPIRED'];

    MIGRATED.forEach((code) => {
      it(`turns an out-of-sync order with errorCode ${code} into rejected and persists it`, async () => {
        const lastAttemptAt = '2025-11-13T12:00:00.000Z';
        const id = await loadLegacy({
          status: 'out-of-sync', retryCount: 10, errorCode: code, errorParams: { modifierId: 'mod-456' }, lastAttemptAt,
        });

        const entry = service.getQueueEntry(id);
        expect(entry?.status).toBe('rejected');
        expect(entry?.rejection).toEqual({
          httpStatus: null, code, params: { modifierId: 'mod-456' }, rejectedAt: lastAttemptAt,
        });
        const persisted = await (service as unknown as Internals).db.get('order-queue', id);
        expect(persisted.status).toBe('rejected');
        expect(persisted.rejection).toBeTruthy();
      });
    });

    it('uses empty params and the current time when errorParams and lastAttemptAt are missing', async () => {
      const before = Date.now();
      const id = await loadLegacy({
        status: 'out-of-sync', errorCode: 'VALIDATION_ERROR', errorParams: null, lastAttemptAt: null,
      });

      const rejection = service.getQueueEntry(id)?.rejection;
      expect(service.getQueueEntry(id)?.status).toBe('rejected');
      expect(rejection?.params).toEqual({});
      expect(rejection?.httpStatus).toBeNull();
      expect(new Date(rejection?.rejectedAt ?? '').getTime()).toBeGreaterThanOrEqual(before);
    });

    KEPT.forEach((code) => {
      it(`keeps an out-of-sync order with errorCode ${code} out-of-sync`, async () => {
        const id = await loadLegacy({ status: 'out-of-sync', retryCount: 10, errorCode: code });

        const entry = service.getQueueEntry(id);
        expect(entry?.status).toBe('out-of-sync');
        expect(entry?.rejection).toBeUndefined();
      });
    });

    it('keeps a legacy out-of-sync order that only has English error text', async () => {
      const id = await loadLegacy({ status: 'out-of-sync', error: 'Request failed', errorCode: undefined });

      expect(service.getQueueEntry(id)?.status).toBe('out-of-sync');
      expect(service.getQueueEntry(id)?.rejection).toBeUndefined();
    });

    it('never touches pending orders, even with an allow-listed errorCode', async () => {
      const id = await loadLegacy({ status: 'pending', retryCount: 3, errorCode: 'VALIDATION_ERROR' });

      expect(service.getQueueEntry(id)?.status).toBe('pending');
      expect(service.getQueueEntry(id)?.rejection).toBeUndefined();
    });
  });

  describe('discarding an order', () => {
    it('remove() deletes the order from the queue and from IndexedDB', async () => {
      const queueId = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');
      await seed(queueId, { status: 'rejected' });

      await service.remove(queueId);

      expect(service.getQueueEntry(queueId)).toBeUndefined();
      const db = (service as unknown as { db: { getAll: (s: string) => Promise<unknown[]> } }).db;
      expect((await db.getAll('order-queue')).length).toBe(0);
    });
  });

  describe('moveRejectedOrderToCart()', () => {
    const cartLine = (): OrderItem => ({
      id: 'cart-line-1',
      productId: 'prod-existing',
      productName: 'Existing',
      basePrice: 5,
      quantity: 1,
      modifiers: [],
      subtotal: 5,
    });

    async function seedRejectedWithTwoLines(code: string, params: Record<string, unknown>): Promise<string> {
      const payload: OrderPayload = {
        items: [
          { productId: 'prod-A', quantity: 2, modifiers: [{ modifierId: 'mod-bad', quantity: 1 }] },
          { productId: 'prod-B', quantity: 3, modifiers: [{ modifierId: 'mod-ok', quantity: 2 }] },
        ],
        totalAmount: 100,
        currency: 'USD',
      };
      const id = await service.enqueue(payload, 'pos-123', 'tenant-456');
      await seed(id, {
        status: 'rejected',
        rejection: { httpStatus: 422, code, params, rejectedAt: new Date().toISOString() },
      });
      return id;
    }

    it('with an empty cart loads the lines minus the offending modifier lines and removes the order', async () => {
      const id = await seedRejectedWithTwoLines('MODIFIER_INACTIVE', { modifierId: 'mod-bad' });

      const result = await service.moveRejectedOrderToCart(id);

      expect(result).toBe('moved');
      const items = cart().orderItems();
      expect(items.length).toBe(1);
      expect(items[0].productId).toBe('prod-B');
      expect(items[0].quantity).toBe(3);
      expect(items[0].modifiers.map((m) => [m.modifierId, m.quantity])).toEqual([['mod-ok', 2]]);
      expect(service.getQueueEntry(id)).toBeUndefined();
    });

    it('persists the cart under the currentOrder storage key', async () => {
      const id = await seedRejectedWithTwoLines('MODIFIER_NOT_ATTACHED', { modifierId: 'mod-bad' });

      await service.moveRejectedOrderToCart(id);

      // cart saved to storage
      const call = storageSpy.set.mock.calls.find((a) => a[0] === 'currentOrder');
      expect(call).toBeDefined();
    });

    it('drops the lines of an inactive product (same identification as the online submit)', async () => {
      const id = await seedRejectedWithTwoLines('PRODUCT_INACTIVE', { productId: 'prod-A' });

      await service.moveRejectedOrderToCart(id);

      expect(cart().orderItems().map((i) => i.productId)).toEqual(['prod-B']);
    });

    it('is blocked when the cart has items: returns cart-not-empty, cart and queue unchanged', async () => {
      const id = await seedRejectedWithTwoLines('MODIFIER_INACTIVE', { modifierId: 'mod-bad' });
      cart().orderItems.set([cartLine()]);
      const queuedBefore = structuredClone(service.getQueueEntry(id));

      const result = await service.moveRejectedOrderToCart(id);

      expect(result).toBe('cart-not-empty');
      expect(cart().orderItems()).toEqual([cartLine()]);
      expect(service.getQueueEntry(id)).toEqual(queuedBefore);
      expect(service.queuedOrders().length).toBe(1);
    });

    it('returns nothing-to-move when every line is offending, leaving cart and queue unchanged', async () => {
      const id = await service.enqueue(
        {
          items: [
            { productId: 'prod-A', quantity: 1, modifiers: [{ modifierId: 'mod-bad', quantity: 1 }] },
            { productId: 'prod-B', quantity: 1, modifiers: [{ modifierId: 'mod-bad', quantity: 2 }] },
          ],
          totalAmount: 10,
          currency: 'USD',
        },
        'pos-123',
        'tenant-456'
      );
      await seed(id, {
        status: 'rejected',
        rejection: { httpStatus: 422, code: 'MODIFIER_INACTIVE', params: { modifierId: 'mod-bad' }, rejectedAt: new Date().toISOString() },
      });
      const queuedBefore = structuredClone(service.getQueueEntry(id));

      const result = await service.moveRejectedOrderToCart(id);

      expect(result).toBe('nothing-to-move');
      expect(cart().orderItems()).toEqual([]);
      expect(service.getQueueEntry(id)).toEqual(queuedBefore);
      expect(productSpy.fetchProductsWithPrices).not.toHaveBeenCalled(); // filter runs before the catalog fetch
    });

    it('does not touch the catalog when the cart is not empty', async () => {
      const id = await seedRejectedWithTwoLines('MODIFIER_INACTIVE', { modifierId: 'mod-bad' });
      cart().orderItems.set([cartLine()]);

      await service.moveRejectedOrderToCart(id);

      expect(productSpy.fetchProductsWithPrices).not.toHaveBeenCalled();
      expect(modifierSpy.fetchProductModifiersOrThrow).not.toHaveBeenCalled();
    });

    it('returns cart-not-empty when the cart gains items while the catalog fetch is in flight', async () => {
      const id = await seedRejectedWithTwoLines('MODIFIER_INACTIVE', { modifierId: 'mod-bad' });
      productSpy.fetchProductsWithPrices.mockImplementation(() => {
        cart().orderItems.set([cartLine()]); // the cashier adds an item meanwhile
        return of(catalog);
      });
      const queuedBefore = structuredClone(service.getQueueEntry(id));

      const result = await service.moveRejectedOrderToCart(id);

      expect(result).toBe('cart-not-empty');
      expect(cart().orderItems()).toEqual([cartLine()]);
      expect(service.getQueueEntry(id)).toEqual(queuedBefore);
    });

    describe('cold start: persisted cart not yet loaded by OrderService', () => {
      const persistedCart = () => ({ items: [cartLine()], currency: 'USD', timestamp: Date.now() });

      /**
       * OrderService is created lazily on the first inject and loads 'currentOrder' from storage
       * asynchronously (setTimeout + slow storage read, like a real cold start). Nothing in this
       * test touches OrderService before the call, so its load is still in flight at that point.
       */
      beforeEach(() => {
        storageSpy.get.mockImplementation((async (key: string) => {
          if (key === 'currentOrder') {
            await settle(60);
            return persistedCart();
          }
          return null;
        }) as never);
      });

      async function expectBlockedAndUntouched(id: string): Promise<void> {
        const queuedBefore = structuredClone(service.getQueueEntry(id));

        const result = await service.moveRejectedOrderToCart(id);
        await settle(200); // let the deferred cart load finish

        expect(result).toBe('cart-not-empty');
        expect(cart().orderItems()).toEqual([cartLine()]);
        expect(service.getQueueEntry(id)).toEqual(queuedBefore);
        // persisted cart must not be overwritten
        expect(storageSpy.set.mock.calls.some((a) => a[0] === 'currentOrder')).toBe(false);
      }

      it('returns cart-not-empty for an order whose every line is offending', async () => {
        const id = await service.enqueue(
          {
            items: [{ productId: 'prod-A', quantity: 1, modifiers: [{ modifierId: 'mod-bad', quantity: 1 }] }],
            totalAmount: 10,
            currency: 'USD',
          },
          'pos-123',
          'tenant-456'
        );
        await seed(id, {
          status: 'rejected',
          rejection: { httpStatus: 422, code: 'MODIFIER_INACTIVE', params: { modifierId: 'mod-bad' }, rejectedAt: new Date().toISOString() },
        });

        await expectBlockedAndUntouched(id);
      });

      it('returns cart-not-empty for a partly valid order and leaves the persisted cart untouched', async () => {
        const id = await seedRejectedWithTwoLines('MODIFIER_INACTIVE', { modifierId: 'mod-bad' });

        await expectBlockedAndUntouched(id);
      });
    });

    describe('rebuilding lines from the current catalog', () => {
      /** CURRENCY_MISMATCH points at no line, so every payload line is a candidate. */
      async function seedRejectedLines(items: OrderPayload['items']): Promise<string> {
        const id = await service.enqueue({ items, totalAmount: 10, currency: 'USD' }, 'pos-123', 'tenant-456');
        await seed(id, {
          status: 'rejected',
          rejection: { httpStatus: 422, code: 'CURRENCY_MISMATCH', params: {}, rejectedAt: new Date().toISOString() },
        });
        return id;
      }

      it('carries the catalog name and price (and modifier name/price), not stale data', async () => {
        const id = await seedRejectedLines([
          { productId: 'prod-B', quantity: 3, modifiers: [{ modifierId: 'mod-ok', quantity: 2 }] },
        ]);

        expect(await service.moveRejectedOrderToCart(id)).toBe('moved');

        const [line] = cart().orderItems();
        expect(line.productName).toBe('Fries Now');
        expect(line.basePrice).toBe(3);
        expect(line.quantity).toBe(3);
        expect(line.modifiers[0].name).toBe('Ketchup');
        expect(line.modifiers[0].priceDelta).toBe(0.5);
        expect(line.modifiers[0].includedQuantity).toBe(1);
        // (3 + 0.5 * max(0, 2 - 1)) * 3
        expect(line.subtotal).toBe(10.5);
      });

      it('fetches the catalog for the order tenant and modifiers per product with the order tenant and pos', async () => {
        const id = await seedRejectedLines([
          { productId: 'prod-B', quantity: 1, modifiers: [{ modifierId: 'mod-ok', quantity: 1 }] },
        ]);

        await service.moveRejectedOrderToCart(id);

        expect(productSpy.fetchProductsWithPrices.mock.lastCall?.[0]).toBe('tenant-456');
        expect(modifierSpy.fetchProductModifiersOrThrow).toHaveBeenCalledTimes(1);
        expect(modifierSpy.fetchProductModifiersOrThrow).toHaveBeenCalledWith('tenant-456', 'prod-B', 'pos-123');
      });

      it('drops a line whose product no longer exists in the catalog', async () => {
        const id = await seedRejectedLines([
          { productId: 'prod-A', quantity: 1, modifiers: [] },
          { productId: 'prod-GONE', quantity: 1, modifiers: [] },
        ]);

        expect(await service.moveRejectedOrderToCart(id)).toBe('moved');

        expect(cart().orderItems().map((i) => i.productId)).toEqual(['prod-A']);
        expect(service.getQueueEntry(id)).toBeUndefined();
      });

      it('drops a line whose modifier is not among the product modifiers', async () => {
        const id = await seedRejectedLines([
          { productId: 'prod-A', quantity: 1, modifiers: [] },
          { productId: 'prod-B', quantity: 1, modifiers: [{ modifierId: 'mod-missing', quantity: 1 }] },
        ]);

        expect(await service.moveRejectedOrderToCart(id)).toBe('moved');

        expect(cart().orderItems().map((i) => i.productId)).toEqual(['prod-A']);
      });

      it('returns nothing-to-move when the catalog drops every line, leaving cart and queue unchanged', async () => {
        const id = await seedRejectedLines([{ productId: 'prod-GONE', quantity: 1, modifiers: [] }]);
        const queuedBefore = structuredClone(service.getQueueEntry(id));

        expect(await service.moveRejectedOrderToCart(id)).toBe('nothing-to-move');

        expect(cart().orderItems()).toEqual([]);
        expect(service.getQueueEntry(id)).toEqual(queuedBefore);
      });

      it('does not fetch modifiers for lines without modifiers', async () => {
        const id = await seedRejectedLines([{ productId: 'prod-A', quantity: 2, modifiers: [] }]);

        await service.moveRejectedOrderToCart(id);

        expect(modifierSpy.fetchProductModifiersOrThrow).not.toHaveBeenCalled();
        expect(cart().orderItems()[0].quantity).toBe(2);
      });

      it('fetches modifiers once per product even with several modified lines of it', async () => {
        catalogModifiers['prod-B'].push({ id: 'mod-2', name: 'Salt', priceDelta: 0, includedQuantity: 0 } as Modifier);
        const id = await seedRejectedLines([
          { productId: 'prod-B', quantity: 1, modifiers: [{ modifierId: 'mod-ok', quantity: 1 }] },
          { productId: 'prod-B', quantity: 1, modifiers: [{ modifierId: 'mod-2', quantity: 1 }] },
        ]);

        await service.moveRejectedOrderToCart(id);

        expect(modifierSpy.fetchProductModifiersOrThrow).toHaveBeenCalledTimes(1);
        expect(cart().orderItems().length).toBe(2);
      });

      [0, 500].forEach((status) => {
        it(`returns catalog-unavailable when fetching modifiers fails with status ${status}`, async () => {
          modifierSpy.fetchProductModifiersOrThrow.mockReturnValue(
            throwError(() => new HttpErrorResponse({ status }))
          );
          const id = await seedRejectedLines([
            { productId: 'prod-A', quantity: 1, modifiers: [] },
            { productId: 'prod-B', quantity: 1, modifiers: [{ modifierId: 'mod-ok', quantity: 1 }] },
          ]);
          const queuedBefore = structuredClone(service.getQueueEntry(id));

          expect(await service.moveRejectedOrderToCart(id)).toBe('catalog-unavailable');

          expect(cart().orderItems()).toEqual([]);
          expect(service.getQueueEntry(id)).toEqual(queuedBefore);
        });
      });

      it('returns catalog-unavailable when the product catalog cannot be fetched', async () => {
        productSpy.fetchProductsWithPrices.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
        const id = await seedRejectedLines([{ productId: 'prod-A', quantity: 1, modifiers: [] }]);
        const queuedBefore = structuredClone(service.getQueueEntry(id));

        expect(await service.moveRejectedOrderToCart(id)).toBe('catalog-unavailable');

        expect(cart().orderItems()).toEqual([]);
        expect(service.getQueueEntry(id)).toEqual(queuedBefore);
      });
    });

    it('throws when the order is not rejected', async () => {
      const id = await service.enqueue(createMockOrderPayload(), 'pos-123', 'tenant-456');

      await expect(service.moveRejectedOrderToCart(id)).rejects.toThrow(/not rejected/);
      expect(service.getQueueEntry(id)?.status).toBe('pending');
      expect(cart().orderItems()).toEqual([]);
      expect(productSpy.fetchProductsWithPrices).not.toHaveBeenCalled();
    });

    it('rejects when the queue entry does not exist', async () => {
      await expect(service.moveRejectedOrderToCart('missing')).rejects.toThrow(/not found/);
    });
  });
});
