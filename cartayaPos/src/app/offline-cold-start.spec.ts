import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MenuController, Platform } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';
import { of, Subscription } from 'rxjs';

import { environment } from '../environments/environment';
import { memoryStorage } from '../testing/memory-storage';
import { createSpyObj } from '../testing/spy-obj';
import { AppComponent } from './app.component';
import { authGuard } from './core/guards/auth.guard';
import { apiErrorInterceptor } from './core/interceptors/api-error.interceptor';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { AuthService } from './core/services/auth.service';
import { CategoryService } from './core/services/category.service';
import { ImageCacheService } from './core/services/image-cache.service';
import { LanguageService } from './core/services/language.service';
import { ModifierService } from './core/services/modifier.service';
import { NotificationService } from './core/services/notification.service';
import { OrderQueueService } from './core/services/order-queue.service';
import { OrderService } from './core/services/order.service';
import { ProductService } from './core/services/product.service';
import { SettingsService } from './core/services/settings.service';
import { StorageService } from './core/services/storage.service';
import { SyncCoordinatorService } from './core/services/sync-coordinator.service';
import { CAPACITOR_APP } from './core/tokens/capacitor-app.token';
import { ProductCatalogPage } from './features/product-catalog/product-catalog.page';
import { Printer } from './services/printer';

const API = `${environment.apiUrl}/api`;

@Component({ template: '' })
class StubPage {}

/**
 * Cold start of the app: real AppComponent startup, AuthService, authGuard,
 * auth interceptor and router; only the network is faked.
 */
describe('Cold start without network', () => {
  const user = { id: 'user-1', email: 'cashier@example.com', name: 'Cashier' };
  const tenant = { id: 't-1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' };
  const pos = { id: 'pos-1', name: 'Main PoS' };
  const tokens = { access_token: 'token-1', refresh_token: 'token-1' };

  /** Lets pending storage promises, requests and navigations run. */
  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  async function coldStart(stored: Record<string, unknown>) {
    const platform = {
      ready: jest.fn().mockResolvedValue('dom'),
      is: () => false,
      backButton: { subscribeWithPriority: () => new Subscription() },
    };
    const productService = Object.assign(createSpyObj('ProductService', ['clearCache', 'fetchProductsWithPrices']), {
      products: signal([]),
      filteredProducts: signal([]),
      isLoading: signal(false),
      error: signal<string | null>(null),
    });
    productService.clearCache.mockResolvedValue(undefined);
    productService.fetchProductsWithPrices.mockReturnValue(of([]));
    const categoryService = Object.assign(createSpyObj('CategoryService', ['fetchCategories']), {
      sortedCategories: signal([]),
    });
    categoryService.fetchCategories.mockReturnValue(of([]));

    TestBed.overrideComponent(ProductCatalogPage, { set: { template: '', imports: [], styles: [], styleUrls: [] } });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'auth/login', component: StubPage },
          { path: 'products', component: ProductCatalogPage, canActivate: [authGuard] },
          { path: 'pos-selection', component: StubPage, canActivate: [authGuard] },
          { path: 'business-selection', component: StubPage, canActivate: [authGuard] },
          { path: '', redirectTo: 'products', pathMatch: 'full' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: StorageService, useValue: memoryStorage(stored) },
        { provide: Platform, useValue: platform },
        { provide: MenuController, useValue: createSpyObj('MenuController', ['isOpen', 'close']) },
        { provide: CAPACITOR_APP, useValue: createSpyObj('App', ['exitApp']) },
        { provide: LanguageService, useValue: createSpyObj('LanguageService', { init: Promise.resolve() }) },
        { provide: SettingsService, useValue: createSpyObj('SettingsService', ['loadTenantSettings']) },
        { provide: SyncCoordinatorService, useValue: createSpyObj('Sync', ['initialize', 'destroy']) },
        { provide: Printer, useValue: createSpyObj('Printer', ['loadPersistedPrinter']) },
        { provide: OrderQueueService, useValue: createSpyObj('OrderQueueService', ['pendingCount']) },
        { provide: OrderService, useValue: createSpyObj('OrderService', ['clearOrder', 'itemCount']) },
        { provide: ProductService, useValue: productService },
        { provide: CategoryService, useValue: categoryService },
        { provide: ModifierService, useValue: createSpyObj('ModifierService', ['fetchProductModifiers']) },
        { provide: ImageCacheService, useValue: createSpyObj('ImageCacheService', { clearCache: Promise.resolve() }) },
        {
          provide: NotificationService,
          useValue: createSpyObj('NotificationService', {
            error: Promise.resolve(),
            warning: Promise.resolve(),
            dismiss: Promise.resolve(),
          }),
        },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
      ],
    });

    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    const app = TestBed.runInInjectionContext(() => new AppComponent());

    // The browser opens /products while the app is still starting up.
    const opening = harness.navigateByUrl('/products');
    await app.ngOnInit();
    await settle();

    /** Fails every request that is waiting, as with no network. */
    async function dropRequests(): Promise<void> {
      for (let round = 0; round < 3; round++) {
        for (const request of http.match(() => true)) {
          if (!request.cancelled) {
            request.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
          }
        }
        await settle();
        harness.detectChanges();
        await settle();
      }
    }

    return { router, http, opening, dropRequests };
  }

  it('keeps a signed-in user on /products when get-session cannot be reached', async () => {
    const app = await coldStart({
      ...tokens,
      currentUser: user,
      selectedTenant: tenant,
      'selectedPos:user-1': pos,
    });
    app.http.expectOne(`${API}/auth/get-session`).error(new ProgressEvent('error'), { status: 0 });

    await app.dropRequests();
    await app.opening;

    expect(app.router.url).toBe('/products');
    expect(TestBed.inject(AuthService).currentUser()).toEqual(user);
  });

  it('does not end at login or on a blank catalog when no business is cached', async () => {
    const app = await coldStart({ ...tokens, currentUser: user });

    await app.dropRequests();
    await app.opening;

    expect(['/business-selection', '/pos-selection']).toContain(app.router.url);
  });

  it('goes to login when a token is stored but no user is', async () => {
    const app = await coldStart({ ...tokens, selectedTenant: tenant });

    await app.dropRequests();
    await app.opening;

    expect(app.router.url).toBe('/auth/login');
  });

  it('goes to login without calling the API when there is no token', async () => {
    const app = await coldStart({});

    app.http.expectNone(`${API}/auth/get-session`);
    await app.opening;
    await settle();

    expect(app.router.url).toBe('/auth/login');
  });
});
