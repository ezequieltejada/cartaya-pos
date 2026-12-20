import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Device } from '@capacitor/device';
import { IonApp, IonBadge, IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonMenu, IonMenuToggle, IonRouterOutlet, IonTitle, IonToggle, IonToolbar, MenuController, Platform } from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { cartOutline, checkmarkCircleOutline, close, closeCircleOutline, cloudUploadOutline, gridOutline, homeOutline, imageOutline, logOutOutline, menu, moonOutline, receiptOutline, settingsOutline, sunnyOutline } from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { BusinessContextService } from './core/services/business-context.service';
import { LanguageService } from './core/services/language.service';
import { LoggerService } from './core/services/logger.service';
import { ThemeService } from './core/services/theme.service';
import { OrderQueueService } from './core/services/order-queue.service';
import { PosService } from './core/services/pos.service';
import { StorageService } from './core/services/storage.service';
import { SettingsService } from './core/services/settings.service';
import { SyncCoordinatorService } from './core/services/sync-coordinator.service';
import { TenantService } from './core/services/tenant.service';
import { CAPACITOR_APP } from './core/tokens/capacitor-app.token';
import { Printer } from './services/printer';
@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet, IonMenu, IonHeader, IonToolbar, IonTitle, IonContent, IonList, IonItem, IonIcon, IonLabel, IonMenuToggle, RouterLink, RouterLinkActive, TranslateModule, IonBadge, IonButtons, IonButton, IonToggle, IonFooter],
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly log = inject(LoggerService).scope('app');
  private platform = inject(Platform);
  private menuController = inject(MenuController);
  private storageService = inject(StorageService);
  protected readonly authService = inject(AuthService);
  private languageService = inject(LanguageService);
  private tenantService = inject(TenantService);
  private posService = inject(PosService);
  private businessContext = inject(BusinessContextService);
  private settingsService = inject(SettingsService);
  private syncCoordinator = inject(SyncCoordinatorService);
  private printerService = inject(Printer);
  queueService = inject(OrderQueueService);
  protected readonly theme = inject(ThemeService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private capApp = inject(CAPACITOR_APP);
  private backButtonSubscription?: Subscription;

  constructor() {
    addIcons({ menu, imageOutline, cartOutline, checkmarkCircleOutline, logOutOutline, homeOutline, gridOutline, settingsOutline, closeCircleOutline, receiptOutline, cloudUploadOutline, close, moonOutline, sunnyOutline });
  }

  async ngOnInit() {
    // Wait for platform to be ready
    await this.platform.ready();
    this.registerBackButtonHandler();

    // Initialize storage first (required by LanguageService)
    try {
      await this.storageService.init();
      await this.authService.loadTokensFromStorage();

      // After storage is initialized, restore tenant selection
      await this.tenantService.restoreSelectedTenant();
      this.printerService.loadPersistedPrinter();
    } catch (error) {
      this.log.error('Failed to initialize storage', error);
    }

    // Initialize language on app startup (depends on StorageService)
    try {
      await this.languageService.init();
    } catch (error) {
      this.log.error('Failed to initialize language', error);
      // Continue with app startup even if language init fails
    }

    // Initialize SyncCoordinator
    this.syncCoordinator.initialize();

    // Check for existing session
    this.authService.checkSession().subscribe({
      next: async (user) => {
        if (user) {
          // Restore the user's PoS selection now that the user is known
          await this.posService.restoreSelectedPos();

          // Load the tenant's currency/timezone for every screen (deep links
          // may land on a page other than the catalog)
          const tenantId = this.tenantService.getCurrentTenantId();
          if (tenantId) {
            this.settingsService.loadTenantSettings(tenantId);
          }

          // Unblock guarded routes: a deep link (/cart, /order-history, ...)
          // that was waiting for the session now continues to its target.
          this.authService.sessionChecked.set(true);

          // Only the login page needs redirecting; '/' already redirects to
          // /products and other URLs are deep links we keep.
          const leaveLogin = (): void => {
            if (this.router.url.startsWith('/auth')) {
              this.router.navigate(['/products'], { replaceUrl: true });
            }
          };
          if (this.tenantService.getSelectedTenant()) {
            leaveLogin();
          }

          // Reconcile the stored business with the user's current memberships.
          // Offline-safe: a failed refresh keeps the stored business.
          const refreshed = await this.businessContext.refresh();
          if (this.tenantService.getSelectedTenant()) {
            leaveLogin();
          } else if (refreshed === 'ok') {
            this.router.navigate(['/business-selection'], { replaceUrl: true });
          }
        } else {
          this.authService.sessionChecked.set(true);
          if (!this.router.url.startsWith('/auth')) {
            this.router.navigate(['/auth/login'], { replaceUrl: true });
          }
        }
      },
      error: () => {
        // Error checking session, navigate to login
        this.authService.sessionChecked.set(true);
        this.router.navigate(['/auth/login'], { replaceUrl: true });
      },
    });
  }

  /**
   * Clean up on component destruction
   * Destroys the SyncCoordinator service
   */
  ngOnDestroy(): void {
    this.backButtonSubscription?.unsubscribe();
    this.syncCoordinator.destroy();
  }

  private registerBackButtonHandler(): void {
    this.backButtonSubscription = this.platform.backButton.subscribeWithPriority(
      10,
      (processNextHandler) => {
        void this.handleBackButton(processNextHandler);
      }
    );
  }

  private async handleBackButton(
    processNextHandler?: () => void
  ): Promise<void> {
    if (!this.platform.is('android')) {
      processNextHandler?.();
      return;
    }

    if (await this.menuController.isOpen('main-menu')) {
      await this.menuController.close('main-menu');
      return;
    }

    if (this.isProductCatalogRootRoute()) {
      await this.capApp.exitApp();
      return;
    }

    processNextHandler?.();
  }

  private isProductCatalogRootRoute(): boolean {
    return this.router.url.split('?')[0].split('#')[0] === '/products';
  }

  /**
   * Detects the device/browser language
   * Priority: Device language (Capacitor) > Browser language > Default (en)
   */
  private async getDetectedLanguage(): Promise<string> {
    try {
      // Try to get device language using Capacitor Device plugin
      const languageCodeResult = await Device.getLanguageCode();
      const deviceLanguage = languageCodeResult.value;

      if (deviceLanguage) {
        this.log.trace('Device language detected', { deviceLanguage });
        // Map common language codes to supported languages (en, es)
        return this.mapLanguageCode(deviceLanguage);
      }
    } catch (error) {
      this.log.warn('Could not retrieve device language', error);
    }

    // Fallback to browser language
    const browserLanguage = this.getBrowserLanguage();
    if (browserLanguage) {
      this.log.trace('Browser language detected', { browserLanguage });
      return this.mapLanguageCode(browserLanguage);
    }

    // Default to English
    this.log.trace('Using default language', { language: 'en' });
    return 'en';
  }

  /**
   * Gets the browser language using navigator API
   */
  private getBrowserLanguage(): string | null {
    const language = navigator.language || (navigator as unknown as { userLanguage?: string }).userLanguage;
    return language || null;
  }

  /**
   * Maps language codes to supported languages
   * Extracts the primary language code (e.g., 'es-MX' -> 'es')
   * Supported languages: ['en', 'es', 'ca']
   */
  private mapLanguageCode(languageCode: string): string {
    if (!languageCode) return 'en';

    // Extract primary language code (e.g., 'es' from 'es-MX')
    const primaryLanguage = languageCode.split('-')[0].toLowerCase();

    // Map to supported languages
    const supportedLanguages: { [key: string]: string } = {
      es: 'es',
      en: 'en',
      ca: 'ca',
    };

    return supportedLanguages[primaryLanguage] || 'en';
  }

  /**
   * Handle language change from LanguageSwitcher component
   * This method is called when the user selects a language from the menu
   * 
   * @param languageCode - The selected language code ('en', 'es', or 'ca')
   */
  onLanguageChanged(languageCode: string): void {
    this.log.trace('Language changed', { languageCode });
    // Optionally close menu after language change for better UX
    // this.menuController.close('main-menu');
  }

  logout() {
    this.authService.logout().subscribe();
  }

  get selectedTenant() {
    return this.tenantService.selectedTenant();
  }

  closeMenu() {
    this.menuController.close('main-menu');
  }
}
