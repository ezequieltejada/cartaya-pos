import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { Tenant } from '../../core/models/tenant.model';
import { AuthService } from '../../core/services/auth.service';
import { BusinessContextService } from '../../core/services/business-context.service';
import { TenantService } from '../../core/services/tenant.service';
import { BusinessSelectionPage } from './business-selection.page';

/** Reads a plain value or a signal. */
const read = <T>(v: unknown): T => (typeof v === 'function' ? (v as () => T)() : (v as T));

describe('BusinessSelectionPage', () => {
  let fixture: ComponentFixture<BusinessSelectionPage>;
  let component: BusinessSelectionPage;
  let router: { navigate: jest.Mock };
  let tenantService: SpyObj<TenantService>;
  let businessContext: SpyObj<BusinessContextService>;
  let authService: SpyObj<AuthService>;
  let revokedName: ReturnType<typeof signal<string | null>>;
  let userTenants: ReturnType<typeof signal<Tenant[]>>;
  let selectedTenant: ReturnType<typeof signal<Tenant | null>>;

  const cafe: Tenant = { id: 't-1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' };
  const bar: Tenant = { id: 't-2', name: 'Bar Norte', slug: 'bar-norte', role: 'Employee' };
  const barSur: Tenant = { id: 't-3', name: 'Bar Norte Sur', slug: 'bar-norte-sur', role: 'Employee' };
  const zeta: Tenant = { id: 't-4', name: 'Zeta Shop', slug: 'zeta-shop', role: 'Owner' };

  async function create(list: Tenant[]): Promise<void> {
    tenantService.fetchUserTenants.mockImplementation(async () => {
      userTenants.set(list);
      return list;
    });
    fixture = TestBed.createComponent(BusinessSelectionPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await settle();
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';

  /** Smallest element whose own text includes the given string. */
  function clickByText(needle: string): void {
    const all = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('*'));
    const matches = all.filter((el) => (el.textContent ?? '').includes(needle));
    const smallest = matches[matches.length - 1];
    expect(smallest).toBeDefined();
    smallest.click();
  }

  function setQuery(value: string): void {
    (component.query as unknown as { set: (v: string) => void }).set(value);
  }

  const lookupError = (): string | null => read<string | null>(component.lookupError);

  beforeEach(() => {
    router = { navigate: jest.fn().mockResolvedValue(true) };
    userTenants = signal<Tenant[]>([]);
    selectedTenant = signal<Tenant | null>(null);

    tenantService = createSpyObj<TenantService>(
      'TenantService',
      ['fetchUserTenants', 'resolveBySlug', 'getSelectedTenant'],
      { userTenants, selectedTenant, isLoading: signal(false) }
    );
    tenantService.getSelectedTenant.mockImplementation(() => selectedTenant());

    revokedName = signal<string | null>(null);
    authService = createSpyObj<AuthService>('AuthService', ['checkSession', 'logout']);
    authService.checkSession.mockReturnValue(of(null));
    authService.logout.mockReturnValue(of(undefined) as ReturnType<AuthService['logout']>);

    businessContext = createSpyObj<BusinessContextService>(
      'BusinessContextService',
      ['selectBusiness', 'refresh'],
      { revokedBusinessName: revokedName }
    );
    businessContext.selectBusiness.mockImplementation(async () => undefined);
    businessContext.refresh.mockImplementation(async () => {
      try {
        await tenantService.fetchUserTenants();
        return 'ok';
      } catch {
        return 'failed';
      }
    });

    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        { provide: Router, useValue: router },
        { provide: TenantService, useValue: tenantService },
        { provide: BusinessContextService, useValue: businessContext },
        { provide: AuthService, useValue: authService },
      ],
    });
  });

  describe('membership changes', () => {
    it('Retry re-checks the session and then refetches the businesses', async () => {
      await create([]);
      tenantService.fetchUserTenants.mockClear();
      tenantService.fetchUserTenants.mockImplementation(async () => {
        userTenants.set([cafe, bar]);
        return [cafe, bar];
      });

      clickByText('BUSINESS_SELECTION.RETRY');
      await settle();

      expect(authService.checkSession).toHaveBeenCalled();
      expect(tenantService.fetchUserTenants).toHaveBeenCalledTimes(1);
      expect(text()).toContain('Cafe Central');
    });

    it('explains a revoked business and offers logout', async () => {
      revokedName.set('Café La Ñapa & Co.');
      await create([]);

      expect(text()).toContain('BUSINESS_SELECTION.REVOKED');
      clickByText('BUSINESS_SELECTION.LOGOUT');
      expect(authService.logout).toHaveBeenCalled();
    });

    it('offers logout on the empty state', async () => {
      await create([]);

      expect(text()).toContain('BUSINESS_SELECTION.EMPTY');
      expect(text()).toContain('BUSINESS_SELECTION.LOGOUT');
    });
  });

  describe('list', () => {
    it('shows the businesses sorted by name', async () => {
      await create([zeta, cafe, barSur, bar]);

      const t = text();
      const order = ['Bar Norte', 'Bar Norte Sur', 'Cafe Central', 'Zeta Shop'].map((n) => t.indexOf(n));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it('renders @slug when the slug is present', async () => {
      await create([cafe, bar]);

      expect(text()).toContain('@cafe-central');
      expect(text()).toContain('@bar-norte');
    });

    it('shows the role label keys', async () => {
      await create([cafe, bar]);

      expect(text()).toContain('BUSINESS_SELECTION.ROLE_OWNER');
      expect(text()).toContain('BUSINESS_SELECTION.ROLE_EMPLOYEE');
    });

    it('selects a business on row click and navigates to /pos-selection with replaceUrl', async () => {
      await create([cafe, bar]);

      clickByText('Bar Norte');
      await settle();

      expect(businessContext.selectBusiness).toHaveBeenCalledWith(bar);
      expect(router.navigate).toHaveBeenCalledWith(['/pos-selection'], { replaceUrl: true });
    });
  });

  describe('filter', () => {
    const ids = (): string[] => component.filtered().map((t: Tenant) => t.id).sort();

    it('matches the name case-insensitively', async () => {
      await create([cafe, bar, barSur, zeta]);
      setQuery('BAR');
      expect(ids()).toEqual(['t-2', 't-3']);
    });

    it('matches the slug', async () => {
      await create([cafe, bar, barSur, zeta]);
      setQuery('norte-sur');
      expect(ids()).toEqual(['t-3']);
    });

    it('ignores a leading @ in the query', async () => {
      await create([cafe, bar, barSur, zeta]);
      setQuery('@cafe');
      expect(ids()).toEqual(['t-1']);
    });

    it('returns everything for an empty query', async () => {
      await create([cafe, bar, barSur, zeta]);
      setQuery('');
      expect(ids()).toEqual(['t-1', 't-2', 't-3', 't-4']);
    });
  });

  describe('onSubmitQuery', () => {
    beforeEach(async () => {
      await create([cafe, bar, barSur, zeta]);
    });

    it('is a no-op for an empty (or "@"-only) query', async () => {
      setQuery('  @ ');

      await component.onSubmitQuery();

      expect(businessContext.selectBusiness).not.toHaveBeenCalled();
      expect(tenantService.resolveBySlug).not.toHaveBeenCalled();
      expect(lookupError()).toBeNull();
    });

    it('step 2: selects the listed tenant whose slug matches exactly, even if several rows match the filter', async () => {
      setQuery('@Bar-Norte');

      await component.onSubmitQuery();

      expect(businessContext.selectBusiness).toHaveBeenCalledWith(bar);
      expect(tenantService.resolveBySlug).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(['/pos-selection'], { replaceUrl: true });
    });

    it('step 3: selects the only row left by the filter', async () => {
      setQuery('cafe');

      await component.onSubmitQuery();

      expect(businessContext.selectBusiness).toHaveBeenCalledWith(cafe);
      expect(tenantService.resolveBySlug).not.toHaveBeenCalled();
    });

    it('step 4: resolves by slug on 200 and selects the returned business', async () => {
      const remote: Tenant = { id: 't-99', name: 'Remote Shop', slug: 'remote-shop', role: 'Employee' };
      tenantService.resolveBySlug.mockResolvedValue(remote);
      setQuery('Remote-Shop');

      await component.onSubmitQuery();

      expect(tenantService.resolveBySlug).toHaveBeenCalledWith('remote-shop');
      expect(businessContext.selectBusiness).toHaveBeenCalledWith(remote);
      expect(router.navigate).toHaveBeenCalledWith(['/pos-selection'], { replaceUrl: true });
    });

    it('step 4: prefers the list entry with the same id as the resolved business', async () => {
      tenantService.resolveBySlug.mockResolvedValue({ ...bar, slug: 'bar-renamed' });
      setQuery('bar-renamed');

      await component.onSubmitQuery();

      expect(businessContext.selectBusiness).toHaveBeenCalledWith(bar);
    });

    it('step 4: a 404 sets HANDLE_NOT_FOUND and does not select or navigate', async () => {
      tenantService.resolveBySlug.mockRejectedValue(
        new HttpErrorResponse({ status: 404, error: { code: 'TENANT_NOT_FOUND' } })
      );
      setQuery('nope-nope');

      await component.onSubmitQuery();

      expect(lookupError()).toBe('BUSINESS_SELECTION.HANDLE_NOT_FOUND');
      expect(businessContext.selectBusiness).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('step 4: status 0 sets AUTH.ERRORS.SERVER_UNREACHABLE', async () => {
      tenantService.resolveBySlug.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
      setQuery('nope-nope');

      await component.onSubmitQuery();

      expect(lookupError()).toBe('AUTH.ERRORS.SERVER_UNREACHABLE');
    });

    it('step 4: other errors map through apiErrorKey', async () => {
      tenantService.resolveBySlug.mockRejectedValue(new HttpErrorResponse({ status: 500 }));
      setQuery('nope-nope');

      await component.onSubmitQuery();

      expect(lookupError()).toBe('API_ERRORS.UNKNOWN_ERROR');
    });

    it.each(['ab', 'Not Valid!', 'bad--slug', 'x'.repeat(41)])(
      'step 5: "%s" sets HANDLE_INVALID_FORMAT and makes NO HTTP call',
      async (input) => {
        setQuery(input);

        await component.onSubmitQuery();

        expect(lookupError()).toBe('BUSINESS_SELECTION.HANDLE_INVALID_FORMAT');
        expect(tenantService.resolveBySlug).not.toHaveBeenCalled();
        expect(businessContext.selectBusiness).not.toHaveBeenCalled();
      }
    );

    it('editing the query clears the lookup error', async () => {
      setQuery('ab');
      await component.onSubmitQuery();
      expect(lookupError()).not.toBeNull();

      setQuery('abc');
      await settle();

      expect(lookupError()).toBeNull();
    });
  });

  describe('loading states', () => {
    it('auto-selects the only business and navigates to /pos-selection without showing the picker', async () => {
      await create([cafe]);

      expect(businessContext.selectBusiness).toHaveBeenCalledWith(cafe);
      expect(router.navigate).toHaveBeenCalledWith(['/pos-selection'], { replaceUrl: true });
    });

    it('does not auto-select when there are several businesses', async () => {
      await create([cafe, bar]);

      expect(businessContext.selectBusiness).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('shows the empty state with a retry button when there are no businesses', async () => {
      await create([]);

      expect(text()).toContain('BUSINESS_SELECTION.EMPTY');
      expect(text()).toContain('BUSINESS_SELECTION.RETRY');
    });

    it('shows SERVER_UNREACHABLE with retry when the fetch fails with status 0', async () => {
      tenantService.fetchUserTenants.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
      fixture = TestBed.createComponent(BusinessSelectionPage);
      component = fixture.componentInstance;
      fixture.detectChanges();
      await settle();

      expect(text()).toContain('AUTH.ERRORS.SERVER_UNREACHABLE');
      expect(text()).toContain('BUSINESS_SELECTION.RETRY');
    });

    it('shows the API error key with retry for other fetch errors', async () => {
      tenantService.fetchUserTenants.mockRejectedValue(new HttpErrorResponse({ status: 500 }));
      fixture = TestBed.createComponent(BusinessSelectionPage);
      component = fixture.componentInstance;
      fixture.detectChanges();
      await settle();

      expect(text()).toContain('API_ERRORS.UNKNOWN_ERROR');
      expect(text()).toContain('BUSINESS_SELECTION.RETRY');
    });

    it('retry reloads the list and shows the businesses after a failure', async () => {
      tenantService.fetchUserTenants.mockRejectedValueOnce(new HttpErrorResponse({ status: 0 }));
      tenantService.fetchUserTenants.mockImplementation(async () => {
        userTenants.set([cafe, bar]);
        return [cafe, bar];
      });
      fixture = TestBed.createComponent(BusinessSelectionPage);
      component = fixture.componentInstance;
      fixture.detectChanges();
      await settle();
      expect(text()).toContain('AUTH.ERRORS.SERVER_UNREACHABLE');

      clickByText('BUSINESS_SELECTION.RETRY');
      await settle();

      expect(text()).toContain('Cafe Central');
      expect(text()).not.toContain('AUTH.ERRORS.SERVER_UNREACHABLE');
    });
  });
});
