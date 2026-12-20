import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MenuController, Platform } from '@ionic/angular/standalone';
import { signal } from '@angular/core';
import type { App } from '@capacitor/app';
import { TranslateService } from '@ngx-translate/core';
import { of, Subscription } from 'rxjs';
import { createSpyObj, SpyObj } from '../testing/spy-obj';
import { AppComponent } from './app.component';
import { CAPACITOR_APP } from './core/tokens/capacitor-app.token';
import { AuthService } from './core/services/auth.service';
import { BusinessContextService } from './core/services/business-context.service';
import { LanguageService } from './core/services/language.service';
import { OrderQueueService } from './core/services/order-queue.service';
import { PosService } from './core/services/pos.service';
import { SettingsService } from './core/services/settings.service';
import { StorageService } from './core/services/storage.service';
import { SyncCoordinatorService } from './core/services/sync-coordinator.service';
import { TenantService } from './core/services/tenant.service';
import { Printer } from './services/printer';

describe('AppComponent', () => {
  let component: AppComponent;
  let router: { navigate: jest.Mock; url: string };
  let platform: SpyObj<Platform> & {
    backButton: { subscribeWithPriority: jest.Mock };
  };
  let menuController: SpyObj<MenuController>;
  let authService: SpyObj<AuthService>;
  let syncCoordinator: SpyObj<SyncCoordinatorService>;
  let capApp: SpyObj<typeof App>;

  beforeEach(() => {
    router = {
      navigate: jest.fn().mockName('navigate').mockResolvedValue(true),
      url: '/products',
    };

    platform = Object.assign(
      createSpyObj('Platform', ['ready', 'is']),
      {
        backButton: {
          subscribeWithPriority: jest
            .fn()
            .mockName('subscribeWithPriority')
            .mockReturnValue(new Subscription()),
        },
      }
    ) as unknown as typeof platform;
    platform.ready.mockResolvedValue(undefined as unknown as string);
    platform.is.mockImplementation((target: string) => target === 'android');

    menuController = createSpyObj('MenuController', ['isOpen', 'close']);
    menuController.isOpen.mockResolvedValue(false);
    menuController.close.mockResolvedValue(true);

    authService = createSpyObj(
      'AuthService',
      ['loadTokensFromStorage', 'checkSession', 'logout'],
      { sessionChecked: signal(false), isAuthenticated: signal(true) }
    );
    authService.loadTokensFromStorage.mockResolvedValue(undefined);
    authService.checkSession.mockReturnValue(of(null));
    authService.logout.mockReturnValue(of(void 0));

    capApp = createSpyObj('App', ['exitApp']);
    syncCoordinator = createSpyObj('SyncCoordinatorService', [
      'initialize',
      'destroy',
    ]);

    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: router },
        { provide: Platform, useValue: platform },
        { provide: MenuController, useValue: menuController },
        { provide: AuthService, useValue: authService },
        {
          provide: StorageService,
          useValue: createSpyObj('StorageService', ['init']),
        },
        {
          provide: LanguageService,
          useValue: createSpyObj('LanguageService', ['init']),
        },
        {
          provide: TenantService,
          useValue: createSpyObj('TenantService', [
            'restoreSelectedTenant',
            'getCurrentTenantId',
            'getSelectedTenant',
          ]),
        },
        {
          provide: SettingsService,
          useValue: createSpyObj('SettingsService', ['loadTenantSettings']),
        },
        {
          provide: PosService,
          useValue: createSpyObj('PosService', ['restoreSelectedPos']),
        },
        {
          provide: BusinessContextService,
          useValue: createSpyObj('BusinessContextService', ['refresh']),
        },
        { provide: SyncCoordinatorService, useValue: syncCoordinator },
        { provide: CAPACITOR_APP, useValue: capApp },
        {
          provide: Printer,
          useValue: createSpyObj('Printer', ['loadPersistedPrinter']),
        },
        {
          provide: OrderQueueService,
          useValue: createSpyObj(
            'OrderQueueService',
            ['pendingCount', 'totalQueueSize'],
            {
              pendingCount: () => 0,
              totalQueueSize: () => 0,
            }
          ),
        },
        {
          provide: TranslateService,
          useValue: createSpyObj('TranslateService', ['instant']),
        },
      ],
    });

    const storageService = TestBed.inject(
      StorageService
    ) as SpyObj<StorageService>;
    storageService.init.mockResolvedValue(undefined);

    const languageService = TestBed.inject(
      LanguageService
    ) as SpyObj<LanguageService>;
    languageService.init.mockResolvedValue(undefined);

    const tenantService = TestBed.inject(
      TenantService
    ) as SpyObj<TenantService>;
    tenantService.restoreSelectedTenant.mockResolvedValue(undefined);
    tenantService.getCurrentTenantId.mockReturnValue('tenant-1');
    tenantService.getSelectedTenant.mockReturnValue({
      id: 'tenant-1',
      name: 'Cafe Central',
      slug: 'cafe-central',
      role: 'Owner',
    });

    const businessContext = TestBed.inject(
      BusinessContextService
    ) as SpyObj<BusinessContextService>;
    businessContext.refresh.mockImplementation(async () => 'ok');

    const posService = TestBed.inject(PosService) as SpyObj<PosService>;
    posService.restoreSelectedPos.mockResolvedValue(undefined);

    component = TestBed.runInInjectionContext(() => new AppComponent());
  });

  it('should create the app', () => {
    expect(component).toBeTruthy();
  });

  it('navigates from the login page to products with replaceUrl when the session is valid', async () => {
    router.url = '/auth/login';
    authService.checkSession.mockReturnValue(of({ id: 'user-1' } as any));

    await component.ngOnInit();

    expect(router.navigate).toHaveBeenCalledWith(['/products'], {
      replaceUrl: true,
    });
    expect(authService.sessionChecked()).toBe(true);
  });

  it('keeps a deep link (e.g. /cart) when the session is valid', async () => {
    router.url = '/cart';
    authService.checkSession.mockReturnValue(of({ id: 'user-1' } as any));

    await component.ngOnInit();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(authService.sessionChecked()).toBe(true);
  });

  it('loads the tenant settings once the session is valid', async () => {
    authService.checkSession.mockReturnValue(of({ id: 'user-1' } as any));

    await component.ngOnInit();

    const settings = TestBed.inject(SettingsService) as SpyObj<SettingsService>;
    expect(settings.loadTenantSettings).toHaveBeenCalledWith('tenant-1');
  });

  describe('business context at startup', () => {
    const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const businessContext = () =>
      TestBed.inject(BusinessContextService) as SpyObj<BusinessContextService>;
    const tenantService = () => TestBed.inject(TenantService) as SpyObj<TenantService>;

    beforeEach(() => {
      router.url = '/cart';
      authService.checkSession.mockReturnValue(of({ id: 'user-1' } as any));
    });

    it('refreshes the businesses once the session is valid', async () => {
      await component.ngOnInit();
      await settle();

      expect(businessContext().refresh).toHaveBeenCalledTimes(1);
    });

    it('does not refresh the businesses when there is no session', async () => {
      authService.checkSession.mockReturnValue(of(null));

      await component.ngOnInit();
      await settle();

      expect(businessContext().refresh).not.toHaveBeenCalled();
    });

    it("goes to business selection when refresh is 'ok' and no business is selected", async () => {
      tenantService().getSelectedTenant.mockReturnValue(null);
      tenantService().getCurrentTenantId.mockReturnValue(null);

      await component.ngOnInit();
      await settle();

      expect(router.navigate).toHaveBeenCalledWith(['/business-selection'], {
        replaceUrl: true,
      });
    });

    it("keeps the current route when refresh is 'ok' and a business is selected", async () => {
      await component.ngOnInit();
      await settle();

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("does not redirect when refresh 'failed', even without a selected business", async () => {
      businessContext().refresh.mockImplementation(async () => 'failed');
      tenantService().getSelectedTenant.mockReturnValue(null);
      tenantService().getCurrentTenantId.mockReturnValue(null);

      await component.ngOnInit();
      await settle();

      expect(router.navigate).not.toHaveBeenCalled();
      expect(authService.sessionChecked()).toBe(true);
    });
  });

  it('navigates to login with replaceUrl when there is no session', async () => {
    authService.checkSession.mockReturnValue(of(null));

    await component.ngOnInit();

    expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], {
      replaceUrl: true,
    });
    expect(authService.sessionChecked()).toBe(true);
  });

  it('exits the app when Android back is pressed on the product catalog root', async () => {
    const exitAppSpy = capApp.exitApp.mockResolvedValue(undefined);
    const processNextHandler = jest.fn().mockName('processNextHandler');
    router.url = '/products';

    await (component as any).handleBackButton(processNextHandler);

    expect(exitAppSpy).toHaveBeenCalled();
    expect(processNextHandler).not.toHaveBeenCalled();
  });

  it('delegates the back button when the current route is not the product catalog root', async () => {
    const exitAppSpy = capApp.exitApp.mockResolvedValue(undefined);
    const processNextHandler = jest.fn().mockName('processNextHandler');
    router.url = '/cart';

    await (component as any).handleBackButton(processNextHandler);

    expect(exitAppSpy).not.toHaveBeenCalled();
    expect(processNextHandler).toHaveBeenCalled();
  });
});
