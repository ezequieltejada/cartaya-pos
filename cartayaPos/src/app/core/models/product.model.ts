/**
 * Picture Model
 * Represents a picture/image for a product
 */
export interface Picture {
  id: string;
  filename: string;
  title: string;
  altText?: string;
  isMain?: boolean;
}

/**
 * Product Model
 * Represents a product in a tenant's catalog
 */
export interface Product {
  id: string;
  name: string;
  sku?: string;
  description?: string;
  category: { categoryId: string; name: string } | null;
  active: boolean;
  /** Low-stock threshold (units); stock at or below it is shown as low. */
  lowStockAlert?: number;
  defaultPriceId?: string;
  defaultPrice?: {
    id: string;
    amount: number;
    currency: string;
  };
  pictures?: Picture[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Price Model
 * Represents pricing information for products
 */
export interface Price {
  id: string;
  amount: number;
  currency: string;
  /**
   * ISO 8601 date when this price becomes valid
   * null means no lower bound on validity
   */
  validFrom: string | null;
  /**
   * ISO 8601 date when this price expires
   * null means no upper bound on validity
   */
  validTo: string | null;
}

/**
 * ProductWithPrice Model
 * Extended product with embedded price information
 * Used for scenarios where product and price data are joined
 */
export interface ProductWithPrice extends Product {
  price?: Price;
}
