import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { Tenant } from '../models/tenant.model';
import { ImageCacheService } from './image-cache.service';
import { StorageService } from './storage.service';
import { TenantService } from './tenant.service';

const API = `${environment.apiUrl}/api`;

describe('TenantService', () => {
  let service: TenantService;
  let httpMock: HttpTestingController;
  let storage: SpyObj<StorageService>;
  let imageCache: SpyObj<ImageCacheService>;

  const cafe: Tenant = { id: 't-1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' };
  const bar: Tenant = { id: 't-2', name: 'Bar Norte', slug: 'bar-norte', role: 'Employee' };

  beforeEach(() => {
    storage = createSpyObj('StorageService', ['get', 'set', 'remove']);
    storage.set.mockResolvedValue(undefined);
    storage.remove.mockResolvedValue(undefined);
    storage.get.mockResolvedValue(null);
    imageCache = createSpyObj('ImageCacheService', ['clearCache']);
    imageCache.clearCache.mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: StorageService, useValue: storage },
        { provide: ImageCacheService, useValue: imageCache },
      ],
    });
    service = TestBed.inject(TenantService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('fetchUserTenants', () => {
    it('GETs /api/tenants, sets userTenants and returns the list', async () => {
      const result = service.fetchUserTenants();

      const req = httpMock.expectOne(`${API}/tenants`);
      expect(req.request.method).toBe('GET');
      req.flush({ data: [cafe, bar] });

      expect(await result).toEqual([cafe, bar]);
      expect(service.userTenants()).toEqual([cafe, bar]);
      expect(service.isLoading()).toBe(false);
    });

    it('keeps a missing slug (today API) and a null slug (before backfill) as-is', async () => {
      const legacy = { id: 't-3', name: 'Legacy', role: 'Owner' } as Tenant;
      const nullSlug: Tenant = { id: 't-4', name: 'Null', slug: null, role: 'Employee' };
      const result = service.fetchUserTenants();

      httpMock.expectOne(`${API}/tenants`).flush({ data: [legacy, nullSlug] });

      const list = await result;
      expect(list[0].slug).toBeUndefined();
      expect(list[1].slug).toBeNull();
    });

    it('does NOT auto-select a tenant, even when the list has exactly one', async () => {
      const result = service.fetchUserTenants();
      httpMock.expectOne(`${API}/tenants`).flush({ data: [cafe] });
      await result;

      expect(service.getSelectedTenant()).toBeNull();
      expect(storage.set).not.toHaveBeenCalled();
    });

    it('rethrows on an HTTP error after resetting isLoading', async () => {
      const result = service.fetchUserTenants().catch((e: unknown) => e);

      httpMock.expectOne(`${API}/tenants`).flush({}, { status: 500, statusText: 'Server Error' });

      const error = await result;
      expect(error).toBeInstanceOf(HttpErrorResponse);
      expect((error as HttpErrorResponse).status).toBe(500);
      expect(service.isLoading()).toBe(false);
    });
  });

  describe('resolveBySlug', () => {
    it('returns the tenant on 200', async () => {
      const result = service.resolveBySlug('cafe-central');

      const req = httpMock.expectOne(`${API}/tenants/by-slug/cafe-central`);
      expect(req.request.method).toBe('GET');
      req.flush({ id: 't-1', slug: 'cafe-central', name: 'Cafe Central', role: 'Owner' });

      expect(await result).toEqual({ id: 't-1', slug: 'cafe-central', name: 'Cafe Central', role: 'Owner' });
    });

    it('trims, strips a leading @ and lowercases the input before the request', async () => {
      const result = service.resolveBySlug('  @Cafe-Central  ');

      httpMock
        .expectOne(`${API}/tenants/by-slug/cafe-central`)
        .flush({ id: 't-1', slug: 'cafe-central', name: 'Cafe Central', role: 'Owner' });

      expect((await result).id).toBe('t-1');
    });

    it('URL-encodes the normalized slug', async () => {
      const result = service.resolveBySlug('a b/c').catch((e: unknown) => e);

      const req = httpMock.expectOne(`${API}/tenants/by-slug/a%20b%2Fc`);
      req.flush({}, { status: 404, statusText: 'Not Found' });
      await result;
    });

    it('propagates a 404 as an HttpErrorResponse', async () => {
      const result = service.resolveBySlug('nope').catch((e: unknown) => e);

      httpMock
        .expectOne(`${API}/tenants/by-slug/nope`)
        .flush({ code: 'TENANT_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });

      const error = await result;
      expect(error).toBeInstanceOf(HttpErrorResponse);
      expect((error as HttpErrorResponse).status).toBe(404);
    });
  });

  describe('selectTenant', () => {
    it('stores the full tenant, including the slug, under selectedTenant', async () => {
      await service.selectTenant(cafe);

      expect(service.getSelectedTenant()).toEqual(cafe);
      expect(service.getCurrentTenantId()).toBe('t-1');
      expect(storage.set).toHaveBeenCalledWith('selectedTenant', cafe);
      expect(storage.set.mock.calls[0][1]).toEqual(expect.objectContaining({ slug: 'cafe-central' }));
    });
  });

  describe('clearSelection / restoreSelectedTenant', () => {
    it('clearSelection empties the signal and removes the storage key', async () => {
      await service.selectTenant(cafe);

      await service.clearSelection();

      expect(service.getSelectedTenant()).toBeNull();
      expect(storage.remove).toHaveBeenCalledWith('selectedTenant');
    });

    it('restoreSelectedTenant restores the stored tenant with its slug', async () => {
      storage.get.mockResolvedValue(cafe);

      await service.restoreSelectedTenant();

      expect(storage.get).toHaveBeenCalledWith('selectedTenant');
      expect(service.getSelectedTenant()).toEqual(cafe);
    });
  });
});
