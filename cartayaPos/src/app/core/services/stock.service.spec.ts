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

  it('uses only the rows of the selected PoS, across pages', async () => {
    const result = firstValueFrom(service.fetchStock('t1', 'pos-1'));
    httpMock.expectOne((r) => r.url === url && r.params.get('offset') === '0').flush({
      data: [
        { id: 's1', productId: 'a', posId: 'pos-1', quantity: 4 },
        { id: 's2', productId: 'b', posId: 'pos-2', quantity: 9 },
      ],
      pagination: { total: 3, limit: 100, offset: 0, hasMore: true },
    });
    httpMock.expectOne((r) => r.url === url && r.params.get('offset') === '100').flush({
      data: [
        { id: 's3', productId: 'c', posId: null, quantity: 3 },
        { id: 's4', productId: 'a', posId: null, quantity: 5 },
      ],
      pagination: { total: 4, limit: 100, offset: 100, hasMore: false },
    });
    // a: own row only (unassigned 5 not added); b, c: tracked but no row here -> out of stock
    expect(await result).toEqual({ a: 4, b: 0, c: 0 });
    expect(service.available('a')).toBe(4);
    expect(service.available('b')).toBe(0);
    expect(service.status({ id: 'c' })).toBe('out');
  });

  it('does not add other PoS or unassigned stock to the own row', async () => {
    const result = firstValueFrom(service.fetchStock('t1', 'pos-1'));
    httpMock.expectOne((r) => r.url === url).flush({
      data: [
        { id: 's1', productId: 'a', posId: 'pos-1', quantity: 2 },
        { id: 's2', productId: 'a', posId: 'pos-2', quantity: 7 },
        { id: 's3', productId: 'a', posId: null, quantity: 11 },
      ],
      pagination: { total: 3, limit: 100, offset: 0, hasMore: false },
    });
    expect(await result).toEqual({ a: 2 });
  });

  it('treats a product without any stock row as untracked', async () => {
    const result = firstValueFrom(service.fetchStock('t1', 'pos-1'));
    httpMock.expectOne((r) => r.url === url).flush({
      data: [{ id: 's1', productId: 'a', posId: 'pos-1', quantity: 1 }],
      pagination: { total: 1, limit: 100, offset: 0, hasMore: false },
    });
    await result;
    expect(service.available('untracked')).toBeNull();
    expect(service.status({ id: 'untracked' })).toBeNull();
  });

  it('sets the available units of a product', () => {
    service.levels.set({ a: 5 });
    service.setAvailable('a', 0);
    service.setAvailable('b', 2);
    expect(service.levels()).toEqual({ a: 0, b: 2 });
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
