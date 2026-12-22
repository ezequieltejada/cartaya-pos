import { TranslateService } from '@ngx-translate/core';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
    HttpTestingController,
    provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular/standalone';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { NetworkService } from '../services/network.service';
import { OrderQueueService } from '../services/order-queue.service';
import { offlineInterceptor } from './offline.interceptor';

describe('OfflineInterceptor', () => {
  let httpClient: HttpClient;
  let httpMock: HttpTestingController;
  let queueService: SpyObj<OrderQueueService>;
  let networkService: SpyObj<NetworkService>;
  let toastController: SpyObj<ToastController>;

  const ORDER_URL =
    'http://localhost:3000/api/tenants/tenant-1/pos/pos-1/orders';
  const ORDER_PAYLOAD = {
    items: [{ productId: 'prod-1', quantity: 1, modifiers: [] }],
    totalAmount: 12.99,
    currency: 'USD',
  };

  beforeEach(() => {
    const queueServiceSpy = createSpyObj('OrderQueueService', [
      'enqueue',
    ]);
    const networkServiceSpy = createSpyObj('NetworkService', [
      'getIsOnline',
    ]);
    const toastControllerSpy = createSpyObj('ToastController', [
      'create',
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([offlineInterceptor])),
        provideHttpClientTesting(),
        { provide: OrderQueueService, useValue: queueServiceSpy },
        { provide: NetworkService, useValue: networkServiceSpy },
        { provide: ToastController, useValue: toastControllerSpy },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
      ],
    });

    httpClient = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    queueService = TestBed.inject(
      OrderQueueService
    ) as SpyObj<OrderQueueService>;
    networkService = TestBed.inject(
      NetworkService
    ) as SpyObj<NetworkService>;
    toastController = TestBed.inject(
      ToastController
    ) as SpyObj<ToastController>;

    // Default: online
    networkService.getIsOnline.mockReturnValue(true);

    // Mock toast
    toastController.create.mockReturnValue(
      Promise.resolve({ present: jest.fn() } as any)
    );
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('Order Request Identification', () => {
    it('should intercept order POST requests', () => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe();

      const req = httpMock.expectOne(ORDER_URL);
      expect(req.request.method).toBe('POST');
      req.flush({ orderId: 'order-1' });
    });

    it('should NOT intercept non-order requests on network error', (done) => {
      const nonOrderUrl =
        'http://localhost:3000/api/tenants/tenant-1/products';

      httpClient.post(nonOrderUrl, {}).subscribe(
        () => done(new Error('Should error')),
        () => {
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(nonOrderUrl);
      req.error(new ErrorEvent('Network error'));
    });

    it('should NOT intercept specific order endpoints like /orders/{id}', (done) => {
      const specificOrderUrl =
        'http://localhost:3000/api/tenants/tenant-1/pos/pos-1/orders/order-123';

      httpClient.post(specificOrderUrl, {}).subscribe(
        () => done(new Error('Should error')),
        () => {
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(specificOrderUrl);
      req.error(new ErrorEvent('Network error'));
    });
  });

  describe('Queueing Logic', () => {
    it('should queue order on network error', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalledWith(
            ORDER_PAYLOAD,
            'pos-1',
            'tenant-1',
            expect.objectContaining({ total: 12.99 }),
            undefined
          );
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should pass the Idempotency-Key of the failed request to the queue', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD, { headers: { 'Idempotency-Key': 'key-1' } }).subscribe(
        () => {
          expect(queueService.enqueue).toHaveBeenCalledWith(
            ORDER_PAYLOAD,
            'pos-1',
            'tenant-1',
            expect.objectContaining({ total: 12.99 }),
            'key-1'
          );
          done();
        },
        () => done(new Error('Should not error'))
      );

      httpMock.expectOne(ORDER_URL).error(new ErrorEvent('Network error'));
    });

    it('should queue order when offline', (done) => {
      networkService.getIsOnline.mockReturnValue(false);
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalled();
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should queue order on 500 server error', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalled();
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Server error', {
        status: 500,
        statusText: 'Internal Server Error',
      });
    });

    it('should queue order on 502 Bad Gateway', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalled();
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });
    });

    it('should queue order on 504 Gateway Timeout', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalled();
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Gateway Timeout', {
        status: 504,
        statusText: 'Gateway Timeout',
      });
    });

    it('should queue order on 408 Request Timeout', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalled();
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Request Timeout', {
        status: 408,
        statusText: 'Request Timeout',
      });
    });

    it('should queue order on 0 status (network error)', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        (response: any) => {
          expect(response.status).toBe('queued');
          expect(queueService.enqueue).toHaveBeenCalled();
          done();
        },
        () => done(new Error('Should not error'))
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Unknown Error'));
    });
  });

  describe('Error Filtering (Non-Queue-Worthy)', () => {
    it('should NOT queue order on 400 Bad Request', (done) => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        () => done(new Error('Should error')),
        (error) => {
          expect(error.status).toBe(400);
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Bad request', { status: 400, statusText: 'Bad Request' });
    });

    it('should NOT queue order on 401 Unauthorized', (done) => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        () => done(new Error('Should error')),
        (error) => {
          expect(error.status).toBe(401);
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
    });

    it('should NOT queue order on 403 Forbidden', (done) => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        () => done(new Error('Should error')),
        (error) => {
          expect(error.status).toBe(403);
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Forbidden', { status: 403, statusText: 'Forbidden' });
    });

    it('should NOT queue order on 404 Not Found', (done) => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        () => done(new Error('Should error')),
        (error) => {
          expect(error.status).toBe(404);
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Not Found', { status: 404, statusText: 'Not Found' });
    });

    it('should NOT queue order on 422 Unprocessable Entity', (done) => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(
        () => done(new Error('Should error')),
        (error) => {
          expect(error.status).toBe(422);
          expect(queueService.enqueue).not.toHaveBeenCalled();
          done();
        }
      );

      const req = httpMock.expectOne(ORDER_URL);
      req.flush('Unprocessable Entity', {
        status: 422,
        statusText: 'Unprocessable Entity',
      });
    });
  });

  describe('Synthetic Response', () => {
    it('should return synthetic 202 Accepted response when queueing', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD, { observe: 'response' }).subscribe((response: any) => {
        expect(response.status).toBe(202);
        expect(response.statusText).toBe('Queued');
        expect(response.body.status).toBe('queued');
        expect(response.body.message).toContain('queued for sync');
        expect(response.body.orderId).toContain('queued-');
        done();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should preserve order data in synthetic response', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD, { observe: 'response' }).subscribe((response: any) => {
        expect(response.body.items).toEqual(ORDER_PAYLOAD.items);
        expect(response.body.totalAmount).toBe(ORDER_PAYLOAD.totalAmount);
        expect(response.body.currency).toBe(ORDER_PAYLOAD.currency);
        expect(response.body.createdAt).toBeDefined();
        done();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should handle missing items in payload', (done) => {
      const payloadWithoutItems = { totalAmount: 10.0, currency: 'USD' };
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, payloadWithoutItems, { observe: 'response' }).subscribe((response: any) => {
        expect(response.body.items).toEqual([]);
        done();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });
  });

  describe('Queue Metadata', () => {
    it('should extract total and itemCount metadata', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      const payload = {
        items: [
          { productId: 'prod-1', quantity: 2, modifiers: [] },
          { productId: 'prod-2', quantity: 1, modifiers: [] },
        ],
        totalAmount: 25.5,
        currency: 'USD',
      };

      httpClient.post(ORDER_URL, payload).subscribe(() => {
        expect(queueService.enqueue).toHaveBeenCalledWith(
          payload,
          'pos-1',
          'tenant-1',
          {
            total: 25.5,
            itemCount: 2,
          },
          undefined
        );
        done();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should handle payload with no items', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      const payload = { items: [], totalAmount: 10.0, currency: 'USD' };

      httpClient.post(ORDER_URL, payload).subscribe(() => {
        expect(queueService.enqueue).toHaveBeenCalledWith(
          payload,
          'pos-1',
          'tenant-1',
          {
            total: 10.0,
            itemCount: 0,
          },
          undefined
        );
        done();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });
  });

  describe('URL Parsing', () => {
    it('should correctly extract tenantId and posId from URL', (done) => {
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(() => {
        expect(queueService.enqueue).toHaveBeenCalledWith(
          ORDER_PAYLOAD,
          'pos-1',
          'tenant-1',
          expect.any(Object),
          undefined
        );
        done();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should handle different URL formats', (done) => {
      const customUrl =
        'http://api.example.com/api/tenants/TENANT-ABC-123/pos/POS-XYZ-789/orders';
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(customUrl, ORDER_PAYLOAD).subscribe(() => {
        expect(queueService.enqueue).toHaveBeenCalledWith(
          ORDER_PAYLOAD,
          'POS-XYZ-789',
          'TENANT-ABC-123',
          expect.any(Object),
          undefined
        );
        done();
      });

      const req = httpMock.expectOne(customUrl);
      req.error(new ErrorEvent('Network error'));
    });
  });

  describe('Toast Notification', () => {
    it('should show toast notification when order queued', (done) => {
      const mockToast = { present: jest.fn().mockName('present') };
      toastController.create.mockReturnValue(
        Promise.resolve(mockToast as any)
      );
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(() => {
        // Give async operations time to complete
        setTimeout(() => {
          expect(toastController.create).toHaveBeenCalledWith(
            expect.objectContaining({
              message: 'COMMON.NETWORK.ORDER_QUEUED',
              position: 'top',
              color: 'warning',
            })
          );
          expect(mockToast.present).toHaveBeenCalled();
          done();
        }, 10);
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });

    it('should include dismiss button in toast', (done) => {
      const mockToast = { present: jest.fn().mockName('present') };
      toastController.create.mockReturnValue(
        Promise.resolve(mockToast as any)
      );
      queueService.enqueue.mockReturnValue(Promise.resolve('queue-1'));

      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe(() => {
        setTimeout(() => {
          const createArgs = toastController.create.mock.lastCall?.[0] as any;
          expect(createArgs?.buttons).toBeDefined();
          const buttons = createArgs?.buttons as any[];
          expect(buttons?.[0]?.text).toBe('COMMON.NETWORK.DISMISS');
          done();
        }, 10);
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });
  });

  describe('Successful Requests', () => {
    it('should pass through successful order submissions', () => {
      httpClient.post(ORDER_URL, ORDER_PAYLOAD).subscribe((response: any) => {
        expect(response.orderId).toBe('order-123');
        expect(queueService.enqueue).not.toHaveBeenCalled();
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.flush({ orderId: 'order-123' });
    });
  });

  describe('Queue Failure Handling', () => {
    it('should still return the synthetic response when the queue write fails', (done) => {
      jest.spyOn(console, 'error').mockImplementation();
      queueService.enqueue.mockReturnValue(
        Promise.reject(new Error('DB Error'))
      );

      httpClient.post(ORDER_URL, ORDER_PAYLOAD, { observe: 'response' }).subscribe({
        next: (response) => {
          expect(response.status).toBe(202);
          done();
        },
        error: () => done(new Error('Should not error')),
      });

      const req = httpMock.expectOne(ORDER_URL);
      req.error(new ErrorEvent('Network error'));
    });
  });
});
