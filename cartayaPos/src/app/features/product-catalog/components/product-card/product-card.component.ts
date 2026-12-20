import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject, signal } from '@angular/core';
import {
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonIcon,
  IonImg
} from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { imageOutline } from 'ionicons/icons';
import { Modifier } from '../../../../core/models/modifier.model';
import { Product } from '../../../../core/models/product.model';
import { ImageCacheService } from '../../../../core/services/image-cache.service';
import { LoggerService } from '../../../../core/services/logger.service';
import { ModifierService } from '../../../../core/services/modifier.service';
import { MoneyService } from '../../../../core/services/money.service';
import { PosService } from '../../../../core/services/pos.service';
import { StockService, StockStatus } from '../../../../core/services/stock.service';
import { TenantService } from '../../../../core/services/tenant.service';
import { TranslateModule } from '@ngx-translate/core';

/**
 * ProductCardComponent
 *
 * Reusable component to display individual product information in the catalog grid.
 * Handles product display, image loading, and tap events.
 *
 * Responsibilities:
 * - Display product information (name, image, price, category, description)
 * - Lazy load product images with fallback
 * - Format price with currency symbol using ProductService, including default modifiers
 * - Display product description (truncated to 2 lines)
 * - Emit tap events to parent component
 */
@Component({
  selector: 'app-product-card',
  standalone: true,
  imports: [
    CommonModule,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonIcon,
    IonImg,
    TranslateModule
  ],
  templateUrl: './product-card.component.html',
  styleUrls: ['./product-card.component.scss'],
})
export class ProductCardComponent implements OnChanges {
  private readonly log = inject(LoggerService).scope('product-card');
  private moneyService = inject(MoneyService);
  private translate = inject(TranslateService);
  private modifierService = inject(ModifierService);
  private tenantService = inject(TenantService);
  private posService = inject(PosService);
  private imageCacheService = inject(ImageCacheService);
  private stockService = inject(StockService);

  constructor() {
    addIcons({ imageOutline });
  }

  /**
   * Product to display in the card
   */
  @Input() product!: Product;

  /**
   * Event emitted when card is tapped
   * Emits the product that was tapped
   */
  @Output() productTapped = new EventEmitter<Product>();

  /**
   * Default modifiers for the product
   */
  private defaultModifiers = signal<Modifier[]>([]);

  /**
   * Product image URL (from cache or null if not available)
   */
  readonly imageUrl = signal<string | null>(null);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['product'] && this.product) {
      this.loadDefaultModifiers();
      this.loadProductImage();
    }
  }

  /**
   * Load default modifiers for the current product
   */
  private loadDefaultModifiers(): void {
    const tenantId = this.tenantService.getCurrentTenantId();
    const pos = this.posService.getSelectedPos();

    if (!tenantId || !pos || !this.product) {
      return;
    }

    this.modifierService
      .fetchProductModifiers(tenantId, this.product.id, pos.id)
      .subscribe({
        next: (modifiers) => {
          // Filter to only default modifiers
          const defaultMods = modifiers.filter((modifier) => modifier.default === true);
          this.defaultModifiers.set(defaultMods);
        },
        error: (error) => {
          this.log.error('Failed to load default modifiers', error, { productId: this.product?.id });
          this.defaultModifiers.set([]);
        },
      });
  }

  /**
   * Load product image URL from cache
   * Finds the main picture from the product and loads it asynchronously
   */
  private async loadProductImage(): Promise<void> {
    const tenantId = this.tenantService.getCurrentTenantId();
    
    if (!tenantId || !this.product?.pictures || this.product.pictures.length === 0) {
      this.imageUrl.set(null);
      return;
    }

    try {
      // Find the main picture or use the first one
      const mainPicture = this.product.pictures.find((p) => p.isMain) || this.product.pictures[0];
      
      if (!mainPicture) {
        this.imageUrl.set(null);
        return;
      }

      const url = await this.imageCacheService.getImageUrl(
        tenantId,
        this.product.id,
        mainPicture.filename
      );
      
      this.imageUrl.set(url);
    } catch (error) {
      this.log.error('Failed to load product image', error, { productId: this.product?.id });
      this.imageUrl.set(null);
    }
  }

  /**
   * Handle image load error
   * Falls back to placeholder icon
   */
  onImageError(): void {
    this.imageUrl.set(null);
  }

  /**
   * Get the formatted price for display
   * Displays base price only. Default modifiers are already included in the base price
   * (as per "Predeterminado: Incluido en precio base"), so we do not add their priceDelta.
   * Falls back to "Price not available" if missing
   * Uses ProductService to format with proper currency symbol
   * @returns Formatted price string with currency symbol or fallback message
   */
  get formattedPrice(): string {
    if (!this.product.defaultPrice) {
      return this.translate.instant('PRODUCT_GRID.PRICE_NOT_AVAILABLE');
    }

    // Grid displays the base price only. Default modifiers are already included
    // in the base price, so we return the base price without adding modifier costs.
    const basePrice = this.product.defaultPrice.amount;

    return this.moneyService.format(basePrice);
  }

  /** Stock status of the product (null when its stock is not tracked). */
  get stockStatus(): StockStatus | null {
    return this.stockService.status(this.product);
  }

  /** Units left, for the low-stock label. */
  get stockCount(): number {
    return this.stockService.available(this.product.id) ?? 0;
  }

  /**
   * Check if product has a description
   * @returns True if product has a non-empty description
   */
  get hasDescription(): boolean {
    return !!this.product.description && this.product.description.trim().length > 0;
  }

  /**
   * Get the image URL for the product
   * Falls back to placeholder if no image URL provided
   * @returns Image URL or placeholder path
   */
  get imageUrlOrPlaceholder(): string {
    // Product model doesn't include imageUrl yet, so always use placeholder
    return 'assets/icon/product-placeholder.png';
  }

  /**
   * Handle tap event on the product card
   * Emits the product to the parent component
   */
  onTap(): void {
    this.productTapped.emit(this.product);
  }
}
