import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { Tenant } from '../models/tenant.model';
import { BusinessContextService } from './business-context.service';
import { OrderService } from './order.service';
import { PosService } from './pos.service';
import { TenantService } from './tenant.service';

describe('BusinessContextService', () => {
  let service: BusinessContextService;
  let tenantService: SpyObj<TenantService>;
  let posService: SpyObj<PosService>;
  let orderService: SpyObj<OrderService>;
  let userTenants: ReturnType<typeof signal<Tenant[]>>;
  let selectedTenant: ReturnType<typeof signal<Tenant | null>>;

  const cafe: Tenant = { id: 't-1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' };
  const bar: Tenant = { id: 't-2', name: 'Bar Norte', slug: 'bar-norte', role: 'Employee' };

  beforeEach(() => {
    userTenants = signal<Tenant[]>([]);
    selectedTenant = signal<Tenant | null>(null);

    tenantService = createSpyObj<TenantService>(
      'TenantService',
      ['fetchUserTenants', 'selectTenant', 'clearSelection', 'getSelectedTenant', 'getCurrentTenantId'],
      { userTenants, selectedTenant }
    );
    tenantService.getSelectedTenant.mockImplementation(() => selectedTenant());
    tenantService.getCurrentTenantId.mockImplementation(() => selectedTenant()?.id ?? null);
    tenantService.selectTenant.mockImplementation(async (t: Tenant) => {
      selectedTenant.set(t);
    });
    tenantService.clearSelection.mockImplementation(async () => {
      selectedTenant.set(null);
    });
    tenantService.fetchUserTenants.mockImplementation(async () => userTenants());

    posService = createSpyObj<PosService>('PosService', ['clearSelection']);
    posService.clearSelection.mockImplementation(async () => undefined);
    orderService = createSpyObj<OrderService>('OrderService', ['clearOrder']);

    TestBed.configureTestingModule({
      providers: [
        { provide: TenantService, useValue: tenantService },
        { provide: PosService, useValue: posService },
        { provide: OrderService, useValue: orderService },
      ],
    });
    service = TestBed.inject(BusinessContextService);
  });

  describe('selectBusiness', () => {
    it('selects the tenant without clearing anything when none was selected', async () => {
      await service.selectBusiness(cafe);

      expect(tenantService.selectTenant).toHaveBeenCalledWith(cafe);
      expect(posService.clearSelection).not.toHaveBeenCalled();
      expect(orderService.clearOrder).not.toHaveBeenCalled();
    });

    it('clears the selected POS and the cart when switching to a different business', async () => {
      selectedTenant.set(cafe);

      await service.selectBusiness(bar);

      expect(posService.clearSelection).toHaveBeenCalledTimes(1);
      expect(orderService.clearOrder).toHaveBeenCalledTimes(1);
      expect(tenantService.selectTenant).toHaveBeenCalledWith(bar);
    });

    it('stores the fresh copy without clearing POS or cart when re-selecting the same id', async () => {
      selectedTenant.set(cafe);
      const renamed: Tenant = { ...cafe, name: 'Cafe Central 2', slug: 'cafe-2' };

      await service.selectBusiness(renamed);

      expect(tenantService.selectTenant).toHaveBeenCalledWith(renamed);
      expect(posService.clearSelection).not.toHaveBeenCalled();
      expect(orderService.clearOrder).not.toHaveBeenCalled();
    });
  });

  describe('clearBusiness', () => {
    it('clears the tenant selection, the selected POS and the cart', async () => {
      selectedTenant.set(cafe);

      await service.clearBusiness();

      expect(tenantService.clearSelection).toHaveBeenCalled();
      expect(posService.clearSelection).toHaveBeenCalled();
      expect(orderService.clearOrder).toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it("returns 'failed' and keeps the stored tenant, POS and cart when the fetch fails", async () => {
      selectedTenant.set(cafe);
      tenantService.fetchUserTenants.mockImplementation(async () => {
        throw new Error('offline');
      });

      const result = await service.refresh();

      expect(result).toBe('failed');
      expect(tenantService.clearSelection).not.toHaveBeenCalled();
      expect(tenantService.selectTenant).not.toHaveBeenCalled();
      expect(posService.clearSelection).not.toHaveBeenCalled();
      expect(orderService.clearOrder).not.toHaveBeenCalled();
      expect(selectedTenant()).toEqual(cafe);
    });

    it("stores the fresh copy (new name and slug) when the stored id is in the list, without clearing", async () => {
      selectedTenant.set(cafe);
      const fresh: Tenant = { ...cafe, name: 'Cafe Renamed', slug: 'cafe-renamed' };
      tenantService.fetchUserTenants.mockImplementation(async () => {
        userTenants.set([fresh, bar]);
        return [fresh, bar];
      });

      const result = await service.refresh();

      expect(result).toBe('ok');
      expect(tenantService.selectTenant).toHaveBeenCalledWith(fresh);
      expect(posService.clearSelection).not.toHaveBeenCalled();
      expect(orderService.clearOrder).not.toHaveBeenCalled();
    });

    it("clears the business when the stored id is no longer in the list", async () => {
      selectedTenant.set(cafe);
      tenantService.fetchUserTenants.mockImplementation(async () => {
        userTenants.set([bar]);
        return [bar];
      });

      const result = await service.refresh();

      expect(result).toBe('ok');
      expect(tenantService.clearSelection).toHaveBeenCalled();
      expect(posService.clearSelection).toHaveBeenCalled();
      expect(orderService.clearOrder).toHaveBeenCalled();
      expect(selectedTenant()).toBeNull();
      expect(service.revokedBusinessName()).toBe('Cafe Central');
    });

    it('forgets the revoked notice once a business is selected', async () => {
      await service.clearRevokedBusiness('Cafe Central');
      expect(service.revokedBusinessName()).toBe('Cafe Central');

      await service.selectBusiness(bar);

      expect(service.revokedBusinessName()).toBeNull();
    });

    it('auto-selects the only business when nothing is stored', async () => {
      tenantService.fetchUserTenants.mockImplementation(async () => {
        userTenants.set([bar]);
        return [bar];
      });

      const result = await service.refresh();

      expect(result).toBe('ok');
      expect(tenantService.selectTenant).toHaveBeenCalledWith(bar);
      expect(selectedTenant()).toEqual(bar);
    });

    it('leaves the business unselected when nothing is stored and there are several', async () => {
      tenantService.fetchUserTenants.mockImplementation(async () => {
        userTenants.set([cafe, bar]);
        return [cafe, bar];
      });

      const result = await service.refresh();

      expect(result).toBe('ok');
      expect(tenantService.selectTenant).not.toHaveBeenCalled();
      expect(selectedTenant()).toBeNull();
    });

    it('leaves the business unselected when nothing is stored and the list is empty', async () => {
      const result = await service.refresh();

      expect(result).toBe('ok');
      expect(tenantService.selectTenant).not.toHaveBeenCalled();
      expect(selectedTenant()).toBeNull();
    });
  });

  describe('hasMultipleBusinesses', () => {
    const read = () => {
      const v = service.hasMultipleBusinesses as unknown;
      return typeof v === 'function' ? (v as () => boolean)() : v;
    };

    it('is false with 0 or 1 businesses', () => {
      expect(read()).toBe(false);
      userTenants.set([cafe]);
      expect(read()).toBe(false);
    });

    it('is true with more than one business', () => {
      userTenants.set([cafe, bar]);
      expect(read()).toBe(true);
    });
  });
});
