import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { environment } from '../../environments/environment';
import { OrderHistoryService } from './order-history.service';

describe('OrderHistoryService - status filter and lifecycle', () => {
  let service: OrderHistoryService;
  let httpMock: HttpTestingController;
  const base = `${environment.apiUrl}/api/tenants/t1/pos/p1/orders`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrderHistoryService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sends ?status= when a status filter is given', () => {
    service.getOrderHistory('t1', 'p1', 24, 50, 0, 'preparing').subscribe();

    const req = httpMock.expectOne((r) => r.url === base);
    expect(req.request.params.get('status')).toBe('preparing');
    req.flush({ data: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } });
  });

  it('sends no status param for the "all" filter', () => {
    service.getOrderHistory('t1', 'p1').subscribe();

    const req = httpMock.expectOne((r) => r.url === base);
    expect(req.request.params.has('status')).toBe(false);
    req.flush({ data: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } });
  });

  it('PATCHes the next status without a reason', () => {
    service.updateOrderStatus('t1', 'p1', 'o1', 'preparing').subscribe();

    const req = httpMock.expectOne(`${base}/o1/status`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ status: 'preparing' });
    req.flush({ orderId: 'o1', status: 'preparing' });
  });

  it('PATCHes a cancellation with the trimmed reason', () => {
    service.updateOrderStatus('t1', 'p1', 'o1', 'cancelled', '  Customer left ').subscribe();

    const req = httpMock.expectOne(`${base}/o1/status`);
    expect(req.request.body).toEqual({ status: 'cancelled', reason: 'Customer left' });
    req.flush({ orderId: 'o1', status: 'cancelled' });
  });

  it('keeps the API error (code) when the transition is refused', () => {
    let error: unknown;
    service.updateOrderStatus('t1', 'p1', 'o1', 'completed').subscribe({ error: (e) => (error = e) });

    httpMock
      .expectOne(`${base}/o1/status`)
      .flush({ code: 'INVALID_STATUS_TRANSITION' }, { status: 409, statusText: 'Conflict' });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect((error as HttpErrorResponse).error.code).toBe('INVALID_STATUS_TRANSITION');
  });
});
