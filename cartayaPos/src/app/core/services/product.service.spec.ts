import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { Router } from '@angular/router';
import { Product } from '../models/product.model';
import { ProductService } from './product.service';
import { StorageService } from './storage.service';
import { TenantService } from './tenant.service';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('ProductService', () => {
  let service: ProductService;
  let httpMock: HttpTestingController;
  let storageService: SpyObj<StorageService>;
  let tenantService: SpyObj<TenantService>;
  let router: SpyObj<Router>;

  const mockProducts: Product[] = [
    {
      id: 'product-1',
      name: 'Cheeseburger',
      sku: 'BURGER-001',
      description: 'Classic burger',
      category: { categoryId: 'cat-1', name: 'Burgers' },
      active: true,
      defaultPriceId: 'price-1',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'product-2',
      name: 'French Fries',
      sku: 'FRIES-001',
      description: 'Crispy fries',
      category: { categoryId: 'cat-2', name: 'Sides' },
      active: true,
      defaultPriceId: 'price-2',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'product-3',
      name: 'Coca Cola',
      description: 'Soft drink',
      category: { categoryId: 'cat-3', name: 'Beverages' },
      active: true,
      defaultPriceId: 'price-3',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'product-4',
      name: 'Grilled Chicken Sandwich',
      sku: 'CHICKEN-001',
      description: 'Juicy grilled chicken',
      category: { categoryId: 'cat-4', name: 'Sandwiches' },
      active: false,
      defaultPriceId: 'price-4',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    },
  ];

  const mockApiResponse = { data: mockProducts };
  const tenantId = 'tenant-123';

  beforeEach(() => {
    const storageServiceSpy = createSpyObj<StorageService>('StorageService', [
      'set',
      'get',
      'remove',
      'clear',
    ]);
    const tenantServiceSpy = createSpyObj<TenantService>('TenantService', [
      'getCurrentTenantId',
    ]);
    const routerSpy = createSpyObj<Router>('Router', ['navigate']);
    tenantServiceSpy.getCurrentTenantId.mockReturnValue(tenantId);

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, TranslateModule.forRoot()],
      providers: [
        ProductService,
        { provide: StorageService, useValue: storageServiceSpy },
        { provide: TenantService, useValue: tenantServiceSpy },
        { provide: Router, useValue: routerSpy },
      ],
    });

    service = TestBed.inject(ProductService);
    httpMock = TestBed.inject(HttpTestingController);
    storageService = TestBed.inject(
      StorageService
    ) as SpyObj<StorageService>;
    tenantService = TestBed.inject(
      TenantService
    ) as SpyObj<TenantService>;
    router = TestBed.inject(Router) as SpyObj<Router>;
  });

  afterEach(() => {
    httpMock.verify();
  });

  // ===== fetchProductsWithPrices(): in-place price edits (#131) =====

  describe('fetchProductsWithPrices() price freshness', () => {
    const product = { ...mockProducts[0], defaultPriceId: 'price-1' };
    const staleCache = {
      prices: { 'price-1': { id: 'price-1', amount: 3.5, currency: 'EUR' } },
      timestamp: Date.now(),
      tenantId,
    };

    /** Answers every pending request until the observable completes. */
    const run = async (forceRefresh: boolean, priceAnswer: 'ok' | 'fail') => {
      storageService.get.mockImplementation((key: string) =>
        Promise.resolve(key.startsWith('prices_') ? staleCache : null)
      );
      storageService.set.mockReturnValue(Promise.resolve());
      let result: any[] = [];
      let done = false;
      service.fetchProductsWithPrices(tenantId, forceRefresh).subscribe((p) => {
        result = p;
        done = true;
      });
      for (let i = 0; i < 50 && !done; i++) {
        await new Promise((r) => setTimeout(r, 0));
        for (const req of httpMock.match(() => true)) {
          if (req.request.url.endsWith('/products')) {
            req.flush({ data: [product] });
          } else if (req.request.url.endsWith('/pictures')) {
            req.flush({ pictures: [] });
          } else if (priceAnswer === 'ok') {
            req.flush({ id: 'price-1', amount: 4.25, currency: 'EUR', validFrom: null, validTo: null });
          } else {
            req.flush('boom', { status: 500, statusText: 'Server Error' });
          }
        }
      }
      return result;
    };

    it('should refetch a cached price on a normal load so an in-place edit shows up', async () => {
      const result = await run(false, 'ok');
      expect(result[0].defaultPrice.amount).toBe(4.25);
      const saved = storageService.set.mock.calls.find((c) => String(c[0]).startsWith('prices_'));
      expect((saved?.[1] as any).prices['price-1'].amount).toBe(4.25);
    });

    it('should refetch the price on forceRefresh', async () => {
      const result = await run(true, 'ok');
      expect(result[0].defaultPrice.amount).toBe(4.25);
    });

    it('should fall back to the cached price when the price request fails', async () => {
      const result = await run(false, 'fail');
      expect(result[0].defaultPrice.amount).toBe(3.5);
    });
  });

  // ===== Service Creation =====

  describe('Service Creation', () => {
    it('should be created', () => {
      expect(service).toBeTruthy();
    });

    it('should have dependencies injected correctly', () => {
      expect(service['httpClient']).toBeTruthy();
      expect(service['storageService']).toBeTruthy();
      expect(service['tenantService']).toBeTruthy();
    });

    it('should initialize signals with correct default values', () => {
      expect(service.products()).toEqual([]);
      expect(service.filterText()).toEqual('');
      expect(service.isLoading()).toBe(false);
      expect(service.error()).toBeNull();
    });

    it('should have filteredProducts computed signal', () => {
      expect(service.filteredProducts).toBeTruthy();
    });
  });

  // ===== fetchProducts() Tests =====

  describe('fetchProducts()', () => {
    it('should fetch products and update signal', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual(mockProducts);
        expect(service.products()).toEqual(mockProducts);
        expect(service.isLoading()).toBe(false);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        expect(req.request.method).toBe('GET');
        req.flush(mockApiResponse);
      });
    });

    it('should set isLoading during fetch', (done) => {
      expect(service.isLoading()).toBe(false);
      storageService.get.mockReturnValue(Promise.resolve(null));

      const subscription = service.fetchProducts(tenantId).subscribe(() => {
        expect(service.isLoading()).toBe(false);
        subscription.unsubscribe();
        done();
      });

      expect(service.isLoading()).toBe(true);

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should use currently selected tenant when no tenantId provided', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts().subscribe(() => {
        expect(tenantService.getCurrentTenantId).toHaveBeenCalled();
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should return empty array when no tenant ID available', (done) => {
      tenantService.getCurrentTenantId.mockReturnValue(null);

      service.fetchProducts().subscribe((products) => {
        expect(products).toEqual([]);
        expect(service.isLoading()).toBe(false);
        done();
      });
    });

    it('should extract data from response', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual(mockProducts);
        expect(products.length).toBe(mockProducts.length);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should cache products after successful fetch', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe(() => {
        expect(storageService.set).toHaveBeenCalled();
        const callArgs = storageService.set.mock.lastCall!;
        expect(callArgs[0]).toMatch(/^products_/);
        const cachedData = callArgs[1] as { products: Product[]; tenantId: string; timestamp: number };
        expect(cachedData.products).toEqual(mockProducts);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should return cached products if valid', (done) => {
      const cache = {
        products: mockProducts,
        timestamp: Date.now(),
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(cache));

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual(mockProducts);
        expect(service.isLoading()).toBe(false);
        // No HTTP request should be made
        done();
      });

      // Verify no HTTP request was made
      httpMock.expectNone((r) =>
        r.url.includes(`/tenants/${tenantId}/products`)
      );
    });

    it('should make API call if cache expired', (done) => {
      const expiredCache = {
        products: mockProducts,
        timestamp: Date.now() - 16 * 60 * 1000, // 16 minutes ago (cache TTL is 15 minutes)
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(expiredCache));
      storageService.remove.mockReturnValue(Promise.resolve());
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual(mockProducts);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        // Verify HTTP request was made despite expired cache
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should remove expired cache from storage', (done) => {
      const expiredCache = {
        products: mockProducts,
        timestamp: Date.now() - 16 * 60 * 1000,
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(expiredCache));
      storageService.remove.mockReturnValue(Promise.resolve());
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe(() => {
        expect(storageService.remove).toHaveBeenCalledWith(
          expect.stringMatching(/^products_/)
        );
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });
  });

  // ===== Filtering Tests =====

  describe('Filtering', () => {
    beforeEach(() => {
      service.products.set(mockProducts);
    });

    it('should filter by product name (case-insensitive)', () => {
      service.setFilterText('burger');
      expect(service.filteredProducts()).toContain(mockProducts[0]);
      expect(service.filteredProducts().length).toBe(1);

      service.setFilterText('CHEESEBURGER');
      expect(service.filteredProducts()).toContain(mockProducts[0]);

      service.setFilterText('chEEseBURger');
      expect(service.filteredProducts()).toContain(mockProducts[0]);
    });

    it('should filter by SKU (case-insensitive)', () => {
      service.setFilterText('burger-001');
      expect(service.filteredProducts()).toContain(mockProducts[0]);

      service.setFilterText('FRIES-001');
      expect(service.filteredProducts()).toContain(mockProducts[1]);
    });

    it('should ignore leading and trailing spaces', () => {
      service.setFilterText('  cheeseburger  ');
      expect(service.filteredProducts()).toEqual([mockProducts[0]]);
    });

    it('should match the description', () => {
      service.setFilterText('crispy');
      expect(service.filteredProducts()).toEqual([mockProducts[1]]);
    });

    it('should ignore accents in both query and product text', () => {
      service.products.set([
        { ...mockProducts[0], id: 'cap', name: 'Cappuccino', description: 'Café con leche' },
      ]);

      service.setFilterText('café');
      expect(service.filteredProducts().length).toBe(1);

      service.setFilterText('cafe');
      expect(service.filteredProducts().length).toBe(1);

      service.setFilterText('CAFÉ ');
      expect(service.filteredProducts().length).toBe(1);
    });

    it('should return all products when filter is only spaces', () => {
      service.setFilterText('   ');
      expect(service.filteredProducts().length).toBe(mockProducts.length);
    });

    it('should return all products when filter is empty', () => {
      service.setFilterText('');
      expect(service.filteredProducts().length).toBe(mockProducts.length);
      expect(service.filteredProducts()).toEqual(mockProducts);
    });

    it('should handle products without SKU gracefully', () => {
      service.setFilterText('coca');
      // Product 3 has no SKU but should still be found by name
      expect(service.filteredProducts()).toContain(mockProducts[2]);
    });

    it('should return empty array when no products match filter', () => {
      service.setFilterText('nonexistent');
      expect(service.filteredProducts().length).toBe(0);
    });

    it('should update filterText signal', () => {
      expect(service.filterText()).toBe('');
      service.setFilterText('test');
      expect(service.filterText()).toBe('test');
    });

    it('should filter across multiple products', () => {
      service.setFilterText('chicken');
      const filtered = service.filteredProducts();
      expect(filtered.length).toBe(1);
      expect(filtered[0].name).toBe('Grilled Chicken Sandwich');
    });

    it('should match partial product names', () => {
      service.setFilterText('fren');
      expect(service.filteredProducts()).toContain(mockProducts[1]);
    });
  });

  // ===== Caching Tests =====

  describe('Caching', () => {
    it('should cache products after successful fetch', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe(() => {
        expect(storageService.set).toHaveBeenCalled();
        const callArgs = storageService.set.mock.lastCall!;
        expect(callArgs[0]).toMatch(/^products_/);
        expect(callArgs[1]).toEqual(
          expect.objectContaining({
            products: mockProducts,
            tenantId,
            timestamp: expect.any(Number),
          })
        );
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should return cached products within TTL', (done) => {
      const cache = {
        products: mockProducts,
        timestamp: Date.now() - 5 * 60 * 1000, // 5 minutes ago (within 15 min TTL)
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(cache));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.products()).toEqual(mockProducts);
        // No HTTP request should be made for valid cache
        done();
      });

      httpMock.expectNone((r) =>
        r.url.includes(`/tenants/${tenantId}/products`)
      );
    });

    it('should make new API call after TTL expired', (done) => {
      const expiredCache = {
        products: [],
        timestamp: Date.now() - 20 * 60 * 1000, // 20 minutes ago (expired)
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(expiredCache));
      storageService.remove.mockReturnValue(Promise.resolve());
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.products()).toEqual(mockProducts);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should call clearCache for specific tenant', async () => {
      storageService.remove.mockReturnValue(Promise.resolve());

      await service.clearCache(tenantId);

      expect(storageService.remove).toHaveBeenCalledWith(
        expect.stringMatching(/^products_/)
      );
    });

    it('should clear all product caches when no tenantId provided', async () => {
      storageService.remove.mockReturnValue(Promise.resolve());
      localStorage.setItem(`products_${tenantId}`, '{}');
      try {
        await service.clearCache();
        expect(storageService.remove).toHaveBeenCalledWith(`products_${tenantId}`);
      } finally {
        localStorage.removeItem(`products_${tenantId}`);
      }
    });

    it('should handle malformed cache gracefully', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.products()).toEqual(mockProducts);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });
  });

  // ===== Error Handling Tests =====

  describe('Error Handling', () => {
    it('should emit empty array on network error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual([]);
        expect(service.isLoading()).toBe(false);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.error(new ErrorEvent('Network error'));
      });
    });

    it('should not crash on 404 error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual([]);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush('Not Found', { status: 404, statusText: 'Not Found' });
      });
    });

    it('should not crash on 500 error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        expect(products).toEqual([]);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush({ code: 'INTERNAL_ERROR', message: 'English' }, { status: 500, statusText: 'Internal Server Error' });
      });
    });

    it('should set isLoading to false on error', (done) => {
      expect(service.isLoading()).toBe(false);
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.isLoading()).toBe(false);
        done();
      });

      expect(service.isLoading()).toBe(true);

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.error(new ErrorEvent('Network error'));
      });
    });

    it('should handle malformed API response gracefully', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        // Should return empty array even with malformed response
        expect(Array.isArray(products)).toBe(true);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        // Send malformed response (missing 'data' property)
        req.flush({ malformed: [] });
      });
    });

    it('should not crash on null response data', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe((products) => {
        // Should handle null data gracefully
        expect(Array.isArray(products)).toBe(true);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush({ data: null });
      });
    });

    it('should log errors to console', (done) => {
      jest.spyOn(console, 'error').mockImplementation();
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(console.error).toHaveBeenCalled();
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.error(new ErrorEvent('Network error'));
      });
    });

    it('should set error signal with user-friendly message on network error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBe('AUTH.ERRORS.SERVER_UNREACHABLE');
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.error(new ErrorEvent('Network error'), { status: 0 });
      });
    });

    it('should set error signal with 401 message on unauthorized error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBe('API_ERRORS.SESSION_EXPIRED');
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush({ code: 'SESSION_EXPIRED', message: 'English' }, { status: 401, statusText: 'Unauthorized' });
      });
    });

    it('should set error signal with 403 message on forbidden error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBe('API_ERRORS.MISSING_PERMISSIONS');
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush({ code: 'MISSING_PERMISSIONS', message: 'English' }, { status: 403, statusText: 'Forbidden' });
      });
    });

    it('should set error signal with 500 message on server error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBe('API_ERRORS.INTERNAL_ERROR');
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush({ code: 'INTERNAL_ERROR', message: 'English' }, { status: 500, statusText: 'Internal Server Error' });
      });
    });

    it('should set generic error message for other errors', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBe('API_ERRORS.UNKNOWN_ERROR');
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush('Bad request', { status: 400, statusText: 'Bad Request' });
      });
    });

    it('should redirect to login on 401 error', (done) => {
      storageService.get.mockReturnValue(Promise.resolve(null));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], { replaceUrl: true });
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
      });
    });

    it('should return cached products on error if available', (done) => {
      const cache = {
        products: mockProducts,
        timestamp: Date.now(),
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(cache));

      service.fetchProducts(tenantId, true).subscribe((products) => {
        expect(products).toEqual(mockProducts);
        expect(service.error()).toBeTruthy();
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.error(new ErrorEvent('Network error'), { status: 0 });
      });
    });

    it('should force refresh when forceRefresh parameter is true', (done) => {
      const cache = {
        products: mockProducts,
        timestamp: Date.now(),
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(cache));
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId, true).subscribe(() => {
        expect(service.products()).toEqual(mockProducts);
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        // Should make API call even with valid cache when forceRefresh is true
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should clear error signal on successful fetch', (done) => {
      service.error.set('Previous error');
      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBeNull();
        done();
      });

      // The service reads the cache (a promise) before calling the API
      setTimeout(() => {
        const req = httpMock.expectOne((r) =>
          r.url.includes(`/tenants/${tenantId}/products`)
        );
        req.flush(mockApiResponse);
      });
    });

    it('should clear error signal when using valid cache', (done) => {
      service.error.set('Previous error');
      const cache = {
        products: mockProducts,
        timestamp: Date.now(),
        tenantId,
      };
      storageService.get.mockReturnValue(Promise.resolve(cache));

      service.fetchProducts(tenantId).subscribe(() => {
        expect(service.error()).toBeNull();
        done();
      });

      httpMock.expectNone((r) =>
        r.url.includes(`/tenants/${tenantId}/products`)
      );
    });
  });

  // ===== Computed Signals Tests =====

  describe('Computed Signals', () => {
    it('should update filteredProducts when products signal changes', () => {
      service.setFilterText('burger');
      service.products.set(mockProducts);

      expect(service.filteredProducts()).toContain(mockProducts[0]);
      expect(service.filteredProducts().length).toBe(1);
    });

    it('should update filteredProducts when filterText signal changes', () => {
      service.products.set(mockProducts);

      service.setFilterText('');
      expect(service.filteredProducts().length).toBe(mockProducts.length);

      service.setFilterText('fries');
      expect(service.filteredProducts().length).toBe(1);
      expect(service.filteredProducts()[0].name).toBe('French Fries');
    });

    it('should reactively update when both signals change', () => {
      service.products.set([mockProducts[0], mockProducts[1]]);
      service.setFilterText('burger');
      expect(service.filteredProducts().length).toBe(1);

      service.products.set(mockProducts);
      expect(service.filteredProducts().length).toBe(1);

      service.setFilterText('');
      expect(service.filteredProducts().length).toBe(mockProducts.length);
    });
  });

  // ===== Integration Tests =====

  describe('Integration', () => {
    /** The service reads the cache (a promise) before calling the API, so let it settle. */
    const flushAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const productsRequest = (id: string) =>
      httpMock.expectOne((r) => r.url.includes(`/tenants/${id}/products`));

    it('should complete full fetch and filter workflow', async () => {
      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      const result = firstValueFrom(service.fetchProducts(tenantId));
      await flushAsync();
      productsRequest(tenantId).flush(mockApiResponse);
      await result;

      // After fetch, products should be loaded
      expect(service.products().length).toBe(mockProducts.length);

      // Filter products
      service.setFilterText('burger');
      expect(service.filteredProducts().length).toBe(1);
      expect(service.filteredProducts()[0].name).toBe('Cheeseburger');

      // Clear filter
      service.setFilterText('');
      expect(service.filteredProducts().length).toBe(mockProducts.length);
    });

    it('should handle cache and filter operations together', async () => {
      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      // First fetch
      const first = firstValueFrom(service.fetchProducts(tenantId));
      await flushAsync();
      productsRequest(tenantId).flush(mockApiResponse);
      await first;

      service.setFilterText('sandwich');
      expect(service.filteredProducts().length).toBe(1);

      // Second fetch should use the cache the first one wrote
      storageService.get.mockReturnValue(
        Promise.resolve({ products: mockProducts, timestamp: Date.now(), tenantId })
      );
      await firstValueFrom(service.fetchProducts(tenantId));

      // No new HTTP request should be made
      httpMock.expectNone((r) => r.url.includes(`/tenants/${tenantId}/products`));
      expect(service.products().length).toBe(mockProducts.length);
      expect(service.filteredProducts().length).toBe(1); // Filter still active
    });

    it('should handle multiple tenant product fetches', async () => {
      const tenant1 = 'tenant-1';
      const tenant2 = 'tenant-2';
      const tenant1Products = [mockProducts[0], mockProducts[1]];
      const tenant2Products = [mockProducts[2], mockProducts[3]];

      storageService.get.mockReturnValue(Promise.resolve(null));
      storageService.set.mockReturnValue(Promise.resolve());

      // Fetch for tenant 1
      const first = firstValueFrom(service.fetchProducts(tenant1));
      await flushAsync();
      productsRequest(tenant1).flush({ data: tenant1Products });
      await first;
      expect(service.products()).toEqual(tenant1Products);

      // Fetch for tenant 2
      const second = firstValueFrom(service.fetchProducts(tenant2));
      await flushAsync();
      productsRequest(tenant2).flush({ data: tenant2Products });
      await second;
      expect(service.products()).toEqual(tenant2Products);
    });
  });

  // ===== Category Filtering Tests =====

  describe('Category Filtering', () => {
    beforeEach(() => {
      // Set up products with categories
      service.products.set(mockProducts);
    });

    it('should initialize with all categories selected', () => {
      expect(service.selectedCategoryId).toBe('all');
      expect(service.selectedCategoryIds()).toEqual(['all']);
    });

    it('should set selected category ID', () => {
      service.setSelectedCategoryId('cat-1');
      expect(service.selectedCategoryId).toBe('cat-1');
      expect(service.selectedCategoryIds()).toEqual(['cat-1']);
    });

    it('should reset to all when setting all', () => {
      service.setSelectedCategoryId('cat-1');
      expect(service.selectedCategoryId).toBe('cat-1');
      
      service.setSelectedCategoryId('all');
      expect(service.selectedCategoryId).toBe('all');
      expect(service.selectedCategoryIds()).toEqual(['all']);
    });

    it('should filter products by single category', () => {
      service.setSelectedCategoryId('cat-1');
      const filtered = service.filteredProducts();
      
      expect(filtered.length).toBe(1);
      expect(filtered[0].id).toBe('product-1');
    });

    it('should show all products when all categories selected', () => {
      service.setSelectedCategoryId('all');
      const filtered = service.filteredProducts();
      
      // Should show all products with categories
      expect(filtered.length).toBeGreaterThan(0);
    });

    it('should combine text filter with category filter', () => {
      service.setSelectedCategoryId('cat-3');
      service.setFilterText('cola');
      
      const filtered = service.filteredProducts();
      expect(filtered.length).toBe(1);
      expect(filtered[0].name).toBe('Coca Cola');
    });

    it('should return empty when text filter matches but category does not', () => {
      service.setSelectedCategoryId('cat-1');
      service.setFilterText('cola');
      
      const filtered = service.filteredProducts();
      expect(filtered.length).toBe(0);
    });

    it('should handle products with null category', () => {
      const productsWithNull = [
        ...mockProducts,
        {
          id: 'product-5',
          name: 'No Category Product',
          active: true,
          category: null,
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
        }
      ];
      service.products.set(productsWithNull);
      
      service.setSelectedCategoryId('cat-1');
      const filtered = service.filteredProducts();
      
      // Should not include product with null category
      expect(filtered.find(p => p.id === 'product-5')).toBeUndefined();
    });
  });
});

