import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { Tenant } from '../../core/models/tenant.model';
import { TenantService } from '../../core/services/tenant.service';
import { Pos } from '../../core/models/pos.model';
import { AuthService } from '../../core/services/auth.service';
import { PosService } from '../../core/services/pos.service';
import { PosSelectionPage } from './pos-selection.page';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('PosSelectionPage', () => {
  let component: PosSelectionPage;
  let router: { navigate: jest.Mock };
  let authService: SpyObj<AuthService>;
  let posService: SpyObj<PosService>;
  let tenantService: SpyObj<TenantService>;
  let selectedTenant: ReturnType<typeof signal<Tenant | null>>;
  let userTenants: ReturnType<typeof signal<Tenant[]>>;

  const cafe: Tenant = { id: 't-1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' };
  const bar: Tenant = { id: 't-2', name: 'Bar Norte', slug: 'bar-norte', role: 'Employee' };

  const mainPos: Pos = {
    id: 'pos-1',
    name: 'Main PoS',
    slug: 'main-pos',
    location: 'Front desk',
    settings: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  };

  const secondPos: Pos = {
    id: 'pos-2',
    name: 'Counter PoS',
    slug: 'counter-pos',
    location: 'Counter',
    settings: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  };

  beforeEach(() => {
    router = {
      navigate: jest.fn().mockResolvedValue(true),
    };

    authService = createSpyObj('AuthService', ['getCurrentUser']);
    authService.getCurrentUser.mockReturnValue({ id: 'user-1' } as any);

    posService = createSpyObj('PosService', [
      'fetchAvailablePos',
      'selectPos',
      'restoreSelectedPos',
      'getSelectedPos',
    ], {
      availablePos: () => [mainPos, secondPos],
      isLoading: () => false,
    });
    posService.fetchAvailablePos.mockReturnValue(of([]));
    posService.selectPos.mockResolvedValue(undefined);
    // async fn returns a native promise; mockResolvedValue yields a zone.js promise that settles a tick too late for these tests
    posService.restoreSelectedPos.mockImplementation(async () => undefined);
    posService.getSelectedPos.mockReturnValue(null);

    selectedTenant = signal<Tenant | null>(cafe);
    userTenants = signal<Tenant[]>([cafe, bar]);
    tenantService = createSpyObj('TenantService', ['getSelectedTenant', 'fetchUserTenants'], {
      selectedTenant,
      userTenants,
    });
    tenantService.getSelectedTenant.mockImplementation(() => selectedTenant());
    tenantService.fetchUserTenants.mockImplementation(async () => userTenants());

    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        { provide: TenantService, useValue: tenantService },
        { provide: Router, useValue: router },
        { provide: AuthService, useValue: authService },
        { provide: PosService, useValue: posService },
      ],
    });

    component = TestBed.runInInjectionContext(() => new PosSelectionPage());
  });

  it('redirects to login with replaceUrl when there is no current user', () => {
    authService.getCurrentUser.mockReturnValue(null);

    component.ngOnInit();

    expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], {
      replaceUrl: true,
    });
  });

  it('navigates to products with replaceUrl after selecting a PoS', async () => {
    component.selectedPosId = 'pos-1';

    await component.onContinue();

    expect(posService.selectPos).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pos-1' })
    );
    expect(router.navigate).toHaveBeenCalledWith(['/products'], {
      replaceUrl: true,
    });
  });

  it('defaults the selection to the first available PoS when nothing was saved', async () => {
    await component.ngOnInit();

    expect(component.selectedPosId).toBe('pos-1');
  });

  it('preselects the saved PoS from storage when it is still available', async () => {
    posService.getSelectedPos.mockReturnValue(secondPos);

    await component.ngOnInit();

    expect(component.selectedPosId).toBe('pos-2');
  });

  it('defaults to the first available PoS when the saved PoS is no longer available', async () => {
    posService.getSelectedPos.mockReturnValue({ ...mainPos, id: 'pos-99' });

    await component.ngOnInit();

    expect(component.selectedPosId).toBe('pos-1');
  });

  describe('re-entry (Ionic reuses the page instance)', () => {
    const barPos: Pos = { ...mainPos, id: 'pos-bar-1', name: 'Bar PoS', slug: 'bar-pos' };
    let currentList: Pos[];

    type WithEnter = { ionViewWillEnter: () => void | Promise<void> };
    const enter = async (): Promise<void> => {
      await (component as unknown as WithEnter).ionViewWillEnter();
      await Promise.resolve();
    };
    // Mirrors Ionic: ngOnInit (first time only) then ionViewWillEnter on every entry.
    const firstEntry = async (): Promise<void> => {
      await component.ngOnInit();
      await enter();
    };

    beforeEach(() => {
      currentList = [mainPos, secondPos];
      (posService as unknown as { availablePos: () => Pos[] }).availablePos = () => currentList;
    });

    it('fetches the PoS list exactly once on first entry', async () => {
      await firstEntry();

      expect(posService.fetchAvailablePos).toHaveBeenCalledTimes(1);
    });

    it('fetches again on a second ionViewWillEnter after the selected business changed', async () => {
      await firstEntry();

      selectedTenant.set(bar);
      currentList = [barPos];
      await enter();

      expect(posService.fetchAvailablePos).toHaveBeenCalledTimes(2);
    });

    it('does not keep or preselect the previous business PoS after the business changed', async () => {
      await firstEntry();
      component.selectedPosId = 'pos-2';
      posService.getSelectedPos.mockReturnValue(secondPos);

      selectedTenant.set(bar);
      currentList = [barPos];
      await enter();

      expect(component.selectedPosId).not.toBe('pos-1');
      expect(component.selectedPosId).not.toBe('pos-2');
      expect(component.selectedPosId).toBe('pos-bar-1');
    });

    it('clears the selection when the new business has no PoS', async () => {
      await firstEntry();
      component.selectedPosId = 'pos-2';

      selectedTenant.set(bar);
      currentList = [];
      await enter();

      expect(component.selectedPosId).toBeUndefined();
    });

    it('redirects to /business-selection on re-entry when no business is selected anymore', async () => {
      await firstEntry();
      router.navigate.mockClear();
      posService.fetchAvailablePos.mockClear();

      selectedTenant.set(null);
      await enter();

      expect(router.navigate).toHaveBeenCalledWith(['/business-selection'], { replaceUrl: true });
      expect(posService.fetchAvailablePos).not.toHaveBeenCalled();
    });
  });

  describe('business context', () => {
    it('redirects to business selection with replaceUrl and does not fetch PoS when no business is selected', () => {
      selectedTenant.set(null);

      component.ngOnInit();

      expect(router.navigate).toHaveBeenCalledWith(['/business-selection'], {
        replaceUrl: true,
      });
      expect(posService.fetchAvailablePos).not.toHaveBeenCalled();
    });

    it('fetches the PoS list when a business is selected', () => {
      component.ngOnInit();

      expect(posService.fetchAvailablePos).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalledWith(['/business-selection'], expect.anything());
    });

    describe('header', () => {
      const render = async (): Promise<string> => {
        const fixture = TestBed.createComponent(PosSelectionPage);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return (fixture.nativeElement as HTMLElement).textContent ?? '';
      };

      it('shows the business name and @slug', async () => {
        const text = await render();

        expect(text).toContain('Cafe Central');
        expect(text).toContain('@cafe-central');
      });

      it('shows the name without "@" when the slug is missing', async () => {
        selectedTenant.set({ id: 't-9', name: 'Legacy Co', role: 'Owner' } as Tenant);

        const text = await render();

        expect(text).toContain('Legacy Co');
        expect(text).not.toContain('@');
      });

      it('shows the name without "@" when the slug is null', async () => {
        selectedTenant.set({ ...cafe, slug: null });

        const text = await render();

        expect(text).toContain('Cafe Central');
        expect(text).not.toContain('@');
      });

      it('shows Change business when the user belongs to more than one business', async () => {
        userTenants.set([cafe, bar]);

        expect(await render()).toContain('BUSINESS_SELECTION.CHANGE_BUSINESS');
      });

      it('navigates to /business-selection when Change business is clicked', async () => {
        const fixture = TestBed.createComponent(PosSelectionPage);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const all = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('*'));
        const matches = all.filter((el) => (el.textContent ?? '').includes('BUSINESS_SELECTION.CHANGE_BUSINESS'));

        expect(matches.length).toBeGreaterThan(0);
        matches[matches.length - 1].click();

        expect(router.navigate).toHaveBeenCalledWith(['/business-selection']);
      });

      it('hides Change business when the user belongs to a single business', async () => {
        userTenants.set([cafe]);

        expect(await render()).not.toContain('BUSINESS_SELECTION.CHANGE_BUSINESS');
      });
    });
  });
});
