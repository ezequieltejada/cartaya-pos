import { CUSTOM_ELEMENTS_SCHEMA, signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MenuController, Platform } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subscription } from 'rxjs';
import { createSpyObj } from '../testing/spy-obj';
import { AppComponent } from './app.component';
import { AuthService } from './core/services/auth.service';
import { BusinessContextService } from './core/services/business-context.service';
import { LanguageService } from './core/services/language.service';
import { OrderQueueService } from './core/services/order-queue.service';
import { PosService } from './core/services/pos.service';
import { SettingsService } from './core/services/settings.service';
import { StorageService } from './core/services/storage.service';
import { SyncCoordinatorService } from './core/services/sync-coordinator.service';
import { TenantService } from './core/services/tenant.service';
import { CAPACITOR_APP } from './core/tokens/capacitor-app.token';
import { Printer } from './services/printer';
import type { Tenant } from './core/models/tenant.model';

describe('AppComponent side menu business header', () => {
  let selected: WritableSignal<Tenant | null>;

  const render = (): HTMLElement => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(() => {
    // Ionic's real ion-menu element logs a harmless drag-listener error in jsdom
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    selected = signal<Tenant | null>(null);
    const tenantService = createSpyObj('TenantService', [
      'restoreSelectedTenant',
      'getCurrentTenantId',
      'getSelectedTenant',
    ]);
    tenantService.restoreSelectedTenant.mockResolvedValue(undefined);
    tenantService.getCurrentTenantId.mockReturnValue(null);
    tenantService.getSelectedTenant.mockReturnValue(null);
    Object.defineProperty(tenantService, 'selectedTenant', {
      get: () => selected,
    });

    const platform = Object.assign(createSpyObj('Platform', ['ready', 'is']), {
      backButton: {
        subscribeWithPriority: jest.fn().mockReturnValue(new Subscription()),
      },
    });
    platform.ready.mockResolvedValue(undefined as unknown as string);
    platform.is.mockReturnValue(false);

    const auth = createSpyObj('AuthService', ['loadTokensFromStorage', 'checkSession', 'logout'], {
      sessionChecked: signal(false),
    });
    auth.loadTokensFromStorage.mockResolvedValue(undefined);
    auth.checkSession.mockReturnValue(of(null));

    const storage = createSpyObj('StorageService', ['init']);
    storage.init.mockResolvedValue(undefined);
    const language = createSpyObj('LanguageService', ['init']);
    language.init.mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        { provide: Router, useValue: { navigate: jest.fn(), url: '/products' } },
        { provide: Platform, useValue: platform },
        { provide: MenuController, useValue: createSpyObj('MenuController', ['isOpen', 'close']) },
        { provide: AuthService, useValue: auth },
        { provide: StorageService, useValue: storage },
        { provide: LanguageService, useValue: language },
        { provide: TenantService, useValue: tenantService },
        { provide: SettingsService, useValue: createSpyObj('SettingsService', ['loadTenantSettings']) },
        { provide: PosService, useValue: createSpyObj('PosService', ['restoreSelectedPos']) },
        { provide: BusinessContextService, useValue: createSpyObj('BusinessContextService', ['refresh']) },
        { provide: SyncCoordinatorService, useValue: createSpyObj('SyncCoordinatorService', ['initialize', 'destroy']) },
        { provide: CAPACITOR_APP, useValue: createSpyObj('App', ['exitApp']) },
        { provide: Printer, useValue: createSpyObj('Printer', ['loadPersistedPrinter']) },
        {
          provide: OrderQueueService,
          useValue: { pendingCount: () => 0, totalQueueSize: () => 0 },
        },
      ],
    });
    TestBed.overrideComponent(AppComponent, {
      set: { imports: [TranslateModule], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
  });

  it('shows the business name and @handle when the tenant has a slug', () => {
    selected.set({ id: 't1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' });

    const el = render();

    expect(el.querySelector('.menu-business__name')?.textContent?.trim()).toBe('Cafe Central');
    expect(el.querySelector('.menu-business__slug')?.textContent?.trim()).toBe('@cafe-central');
  });

  it('shows only the business name when the slug is missing', () => {
    selected.set({ id: 't1', name: 'Cafe Central', role: 'Owner' });

    const el = render();

    expect(el.querySelector('.menu-business__name')?.textContent?.trim()).toBe('Cafe Central');
    expect(el.querySelector('.menu-business__slug')).toBeNull();
    expect(el.textContent).not.toContain('@');
  });

  it('shows only the business name when the slug is null', () => {
    selected.set({ id: 't1', name: 'Cafe Central', slug: null, role: 'Employee' });

    const el = render();

    expect(el.querySelector('.menu-business__slug')).toBeNull();
  });

  it('shows no business header when no tenant is selected', () => {
    const el = render();

    expect(el.querySelector('.menu-business')).toBeNull();
  });
});
