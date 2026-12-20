import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { StockService } from './stock.service';

describe('StockService', () => {
  let service: StockService;
  let httpMock: HttpTestingController;
  const url = `${environment.apiUrl}/api/tenants/t1/stock`;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(StockService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('keeps rows of the selected PoS and tenant-wide rows, across pages', async () => {
    const result = firstValueFrom(service.fetchStock('t1', 'pos-1'));
    httpMock.expectOne((r) => r.url === url && r.params.get('offset') === '0').flush({
      data: [
        { id: 's1', productId: 'a', posId: 'pos-1', quantity: 0 },
        { id: 's2', productId: 'b', posId: 'pos-2', quantity: 9 },
      ],
      pagination: { total: 3, limit: 100, offset: 0, hasMore: true },
    });
    httpMock.expectOne((r) => r.url === url && r.params.get('offset') === '100').flush({
      data: [{ id: 's3', productId: 'c', posId: null, quantity: 3 }],
      pagination: { total: 3, limit: 100, offset: 100, hasMore: false },
    });
    expect(await result).toEqual({ a: 0, c: 3 });
    expect(service.available('a')).toBe(0);
    expect(service.available('b')).toBeNull();
  });

  it('computes status from the low-stock threshold', () => {
    service.levels.set({ a: 0, b: 3, c: 20, d: 8 });
    expect(service.status({ id: 'a' })).toBe('out');
    expect(service.status({ id: 'b' })).toBe('low');
    expect(service.status({ id: 'c' })).toBe('ok');
    expect(service.status({ id: 'd', lowStockAlert: 10 })).toBe('low');
    expect(service.status({ id: 'z' })).toBeNull();
  });

  it('keeps previous levels when the request fails', async () => {
    service.levels.set({ a: 2 });
    const result = firstValueFrom(service.fetchStock('t1', 'pos-1'));
    httpMock.expectOne((r) => r.url === url).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(await result).toEqual({ a: 2 });
  });
});
