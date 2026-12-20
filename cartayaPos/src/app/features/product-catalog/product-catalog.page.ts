import { ScrollingModule } from '@angular/cdk/scrolling';
import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonBadge,
  IonButton,
  IonCol,
  IonContent,
  IonFab,
  IonFabButton,
  IonGrid, IonIcon,
  IonRouterOutlet,
  IonRow,
  IonSearchbar,
  IonSpinner
} from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { alertCircleOutline, cartOutline, refreshOutline, searchOutline, settingsOutline } from 'ionicons/icons';
import { Pos } from '../../core/models/pos.model';
import { Product } from '../../core/models/product.model';
import { AuthService } from '../../core/services/auth.service';
import { CategoryService } from '../../core/services/category.service';
import { ModifierService } from '../../core/services/modifier.service';
import { OrderService } from '../../core/services/order.service';
import { PosService } from '../../core/services/pos.service';
import { ProductService } from '../../core/services/product.service';
import { StockService } from '../../core/services/stock.service';
import { SettingsService } from '../../core/services/settings.service';
import { TenantService } from '../../core/services/tenant.service';
import { LoggerService } from '../../core/services/logger.service';
import { Printer } from '../../services/printer';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { ProductCardComponent } from './components/product-card/product-card.component';
import { NotificationService } from '../../core/services/notification.service';
import { OfflineOrderWarningComponent } from '../../shared/components/offline-order-warning/offline-order-warning.component';

/**
 * ProductCatalogPage Component
 *
 * Displays products in a responsive Ionic grid with loading and empty states.
 * Manages product fetching on initialization and handles responsive grid layout.
 *
 * Responsible for:
 * - Fetching products using ProductService
 * - Fetching categories using CategoryService
 * - Managing loading state during product fetch
 * - Displaying products in a responsive grid layout
 * - Showing loading spinner and empty state
 * - Displaying PoS info in header
 * - Managing category filter
 *
 * Grid Layout:
 * - 2 columns on mobile (size="6")
 * - 3 columns on tablet (sizeMd="4")
 * - 4 columns on desktop (sizeLg="3")
 */
@Component({
  selector: 'app-product-catalog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ScrollingModule,
    OfflineOrderWarningComponent,
    TranslateModule,
    IonContent,
    IonButton,
    IonIcon,
    IonBadge,
    IonGrid,
    IonRow,
    IonCol,
    IonSpinner,
    IonSearchbar,
    IonFab,
    IonFabButton,
    PageHeaderComponent,
    ProductCardComponent,
  ],
  templateUrl: './product-catalog.page.html',
  styleUrls: ['./product-catalog.page.scss'],
})
export class ProductCatalogPage implements OnInit, OnDestroy {
  private readonly log = inject(LoggerService).scope('product-catalog');
  private productService = inject(ProductService);
  private categoryService = inject(CategoryService);
  private tenantService = inject(TenantService);
  private settingsService = inject(SettingsService);
  private stockService = inject(StockService);
  private posService = inject(PosService);
  private router = inject(Router);
  private notifications = inject(NotificationService);
  private modifierService = inject(ModifierService);
  private translate = inject(TranslateService);
  protected printerService = inject(Printer);
  orderService = inject(OrderService);
  private authService = inject(AuthService);
  private ionRouterOutlet = inject(IonRouterOutlet, { optional: true });

  constructor() {
    // Register ionicons for printer unavailable message
    addIcons({alertCircleOutline,refreshOutline,settingsOutline,searchOutline,cartOutline});

    // Persistent notices (as toasts): load error with Retry, printer unavailable with a settings shortcut.
    effect(() => {
      const error = this.errorMessage;
      if (!error) {
        void this.notifications.dismiss(ProductCatalogPage.ERROR_NOTICE_ID);
        return;
      }
      void this.notifications.error(error, {
        id: ProductCatalogPage.ERROR_NOTICE_ID,
        duration: 0,
        action: { text: this.translate.instant('PRODUCT_GRID.RETRY_BUTTON'), handler: () => this.retry() },
        dismissText: this.translate.instant('COMMON.NETWORK.DISMISS'),
      });
    });

    effect(() => {
      if (!this.isPrinterUnavailable) {
        void this.notifications.dismiss(ProductCatalogPage.PRINTER_NOTICE_ID);
        return;
      }
      void this.notifications.warning(this.translate.instant('PRODUCT_GRID.PRINTER_UNAVAILABLE'), {
        id: ProductCatalogPage.PRINTER_NOTICE_ID,
        duration: 0,
        icon: 'print-outline',
        action: {
          text: this.translate.instant('PRODUCT_GRID.GO_TO_SETTINGS'),
          handler: () => this.navigateToSettings(),
        },
        dismissText: this.translate.instant('COMMON.NETWORK.DISMISS'),
      });
    });
  }

  private static readonly ERROR_NOTICE_ID = 'catalog-error';
  private static readonly PRINTER_NOTICE_ID = 'catalog-printer-unavailable';

  /**
   * Computed signal for reactive cart item count
   */
  itemCount = computed(() => this.orderService.itemCount());

  /**
   * Computed signal for categories with product counts
   * Transforms categories to include product count and sorts alphabetically
   */
  categoriesWithCount = computed(() => {
    const products = this.productService.products();
    return this.categoryService
      .sortedCategories()
      .map((category) => ({
        id: category.id,
        name: category.name,
        productCount: products.filter((p) => p.category?.categoryId === category.id).length,
      }))
      // Empty categories are noise for the cashier
      .filter((category) => category.productCount > 0);
  });

  searchQuery = '';
  private modifierCheckCache = new Map<string, boolean>();

  ngOnInit(): void {
    // Disable the swipe-back gesture on this page
    // This prevents users from accidentally navigating back to the login page
    // The side menu is still accessible via the menu button
    if (this.ionRouterOutlet) {
      this.ionRouterOutlet.swipeGesture = false;
    }

    this.checkPosSelection();
    this.loadTenantSettings();
    this.loadCategories();
    this.loadProducts();
  }

  /**
   * Load tenant settings (currency, timezone)
   * This must happen early so that OrderService can use the correct currency
   */
  private loadTenantSettings(): void {
    const tenantId = this.tenantService.getCurrentTenantId();

    if (!tenantId) {
      this.log.warn('No tenant selected when loading settings');
      return;
    }

    this.settingsService.loadTenantSettings(tenantId);
  }

  /**
   * Load categories for the current tenant
   * Clears cache when PoS changes to force fresh data
   */
  private loadCategories(): void {
    const tenantId = this.tenantService.getCurrentTenantId();

    if (!tenantId) {
      this.log.warn('No tenant selected when loading categories');
      return;
    }

    this.categoryService.fetchCategories(tenantId).subscribe({
      next: () => {
        // Categories are updated in the signal
      },
      error: () => {
        // Error is handled in the service
      },
    });
  }

  /**
   * Check if a POS is selected, redirect to selection if not
   */
  private checkPosSelection(): void {
    const selectedPos = this.posService.getSelectedPos();
    if (!selectedPos) {
      this.router.navigate(['/pos-selection']);
      return;
    }
  }

  /**
   * Fetch products for the current tenant
   * Clears cache when PoS changes to force fresh data
   * Products will be displayed once loading is complete
   * Uses fetchProductsWithPrices to fetch prices in batches
   */
  private async loadProducts(): Promise<void> {
    const tenantId = this.tenantService.getCurrentTenantId();

    if (!tenantId) {
      this.log.error('No tenant selected, redirecting to tenant selection');
      // Without a PoS, checkPosSelection is already navigating away and a
      // second navigation would cancel it
      if (this.posService.getSelectedPos()) {
        this.router.navigate(['/']);
      }
      return;
    }

    // Clear cache to force fresh data on PoS switch
    await this.productService.clearCache(tenantId);
    this.loadStock(tenantId);

    this.productService.fetchProductsWithPrices(tenantId).subscribe({
      next: () => {
        // Products are updated in the signal
      },
      error: () => {
        // Error is handled in the service
      },
    });
  }

  /** Refreshes stock levels of the selected PoS (advisory; API enforces on confirm). */
  private loadStock(tenantId: string): void {
    const posId = this.posService.getSelectedPos()?.id;
    if (!posId) return;
    this.stockService.fetchStock(tenantId, posId).subscribe();
  }

  /**
   * Warns that the requested quantity exceeds the available stock.
   * Returns true when the product can be added.
   */
  private async ensureStock(product: Product): Promise<boolean> {
    if (this.orderService.remainingStock(product.id) >= 1) return true;
    const key = this.stockService.available(product.id) === 0
      ? 'PRODUCT_GRID.OUT_OF_STOCK'
      : 'PRODUCT_GRID.STOCK_LIMIT';
    const message = key === 'PRODUCT_GRID.OUT_OF_STOCK'
      ? `"${product.name}": ${this.translate.instant(key)}`
      : this.translate.instant(key, {
          name: product.name,
          available: this.stockService.available(product.id),
        });
    await this.notifications.warning(message);
    return false;
  }

  /**
   * Get all products from the ProductService signal
   */
  get products(): Product[] {
    return this.productService.filteredProducts();
  }

  /**
   * Get loading state from ProductService signal
   */
  get isLoading(): boolean {
    return this.productService.isLoading();
  }

  /**
   * Get the currently selected PoS location
   */
  get selectedPos(): Pos | null {
    return this.posService.getSelectedPos();
  }

  /**
   * Get error message from ProductService signal
   */
  get errorMessage(): string | null {
    return this.productService.error();
  }

  /**
   * Get current user for menu display
   */
  get currentUser(): any {
    return this.authService.getCurrentUser();
  }

  /**
   * Get printer availability status
   * Returns true if printer is available, false if unavailable/disconnected
   */
  get isPrinterUnavailable(): boolean {
    return this.printerService.isConnected && !this.printerService.printerAvailable();
  }

  /**
   * Get the currently selected category ID
   */
  get selectedCategoryId(): string {
    return this.productService.selectedCategoryId;
  }

  /**
   * Handle search input with debouncing
   * Updates the ProductService filter text to trigger filtered products recomputation
   * @param event - The ionInput event from IonSearchbar
   */
  onSearchInput(event: any): void {
    const query = event.target.value || '';
    this.productService.setFilterText(query);
  }

  /**
   * Clear the search query and reset the filter
   */
  clearSearch(): void {
    this.searchQuery = '';
    this.productService.setFilterText('');
  }

  /**
   * Handle category selection change
   * Updates the ProductService selected category ID
   * @param event - IonChange event from IonSelect
   */
  onCategoryChange(event: any): void {
    this.selectCategory(event.detail.value);
  }

  /** Select a category chip ('all' clears the filter). */
  selectCategory(categoryId: string, event?: Event): void {
    this.productService.setSelectedCategoryId(categoryId);
    // Keep the chosen chip in view when the row scrolls (many categories on a phone).
    (event?.currentTarget as HTMLElement | null)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  /**
   * Retry fetching products after an error
   * Forces refresh from API, bypassing cache
   * Uses fetchProductsWithPrices to include price data
   */
  retry(): void {
    const tenantId = this.tenantService.getCurrentTenantId();
    if (tenantId) {
      this.loadStock(tenantId);
      this.productService.fetchProductsWithPrices(tenantId, true).subscribe();
    }
  }

  /**
   * Handle product selection
   * Checks if product has modifiers and either navigates to ModifiersPage
   * or adds directly to order
   * @param product - The selected product
   */
   async onProductTap(product: Product): Promise<void> {
     this.log.trace('Product selected', {
       productId: product.id,
       productName: product.name,
       price: product.defaultPrice,
     });

     if (!(await this.ensureStock(product))) return;

     // Check if product has modifiers
     const hasModifiers = await this.checkProductModifiers(product);

     if (hasModifiers) {
       // Navigate to modifiers page with product data via route state
       this.router.navigate(['/products', product.id, 'modifiers'], {
         state: { product },
       });
     } else {
       // Add directly to order without modifiers
       this.log.trace('Adding product directly without modifiers', {
         productId: product.id,
         defaultPrice: product.defaultPrice
       });
       this.orderService.addConfiguredProduct(product, []);
       await this.showSuccessToast(`"${product.name}" ` + this.translate.instant('PRODUCT_GRID.PRODUCT_ADDED'));
     }
   }

  /**
   * Check if product has modifiers
   * Uses API call to fetch modifiers for the product, with caching
   * Returns true if product has any active modifiers
   * Returns false if no modifiers, API error, or product is invalid
   * @param product - Product to check
   * @returns true if product has modifiers
   */
  private async checkProductModifiers(product: Product): Promise<boolean> {
    // Check cache first to avoid repeated API calls
    if (this.modifierCheckCache.has(product.id)) {
      return this.modifierCheckCache.get(product.id) || false;
    }

    try {
      const tenantId = this.tenantService.getCurrentTenantId();
      const pos = this.posService.getSelectedPos();

      if (!tenantId || !pos) {
        this.log.warn('Cannot check modifiers, missing tenantId or PoS');
        return false;
      }

      // Fetch modifiers from API
      const modifiers = await this.modifierService
        .fetchProductModifiers(tenantId, product.id, pos.id)
        .toPromise();

      // Determine if product has modifiers
      const hasModifiers = (modifiers?.length ?? 0) > 0;

      // Cache the result
      this.modifierCheckCache.set(product.id, hasModifiers);

      return hasModifiers;
    } catch (error) {
      this.log.error('Failed to check product modifiers', error, { productId: product.id });
      // On error, assume no modifiers to allow graceful degradation
      this.modifierCheckCache.set(product.id, false);
      return false;
    }
  }

  /**
   * Show success toast when product is added to order
   * @param message - Success message to display
   */
  private async showSuccessToast(message: string): Promise<void> {
    await this.notifications.success(message);
  }

  /**
   * Navigate to the cart page
   */
  navigateToCart(): void {
    this.router.navigate(['/cart']);
  }

  /**
   * Handle logout
   */
  logout(): void {
    this.authService.logout().subscribe();
  }

  /**
   * Navigate to products page
   */
  navigateToProducts(): void {
    this.router.navigate(['/products']);
  }

  /**
   * Navigate to settings page
   */
  navigateToSettings(): void {
    this.router.navigate(['/settings']);
  }

  ngOnDestroy(): void {
    void this.notifications.dismiss(ProductCatalogPage.ERROR_NOTICE_ID);
    void this.notifications.dismiss(ProductCatalogPage.PRINTER_NOTICE_ID);
    // Restore the swipe-back gesture when leaving this page
    if (this.ionRouterOutlet) {
      this.ionRouterOutlet.swipeGesture = true;
    }
  }
}
