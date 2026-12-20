import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, expand, map, of, reduce, tap, EMPTY } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Product } from '../models/product.model';
import { LoggerService } from './logger.service';

interface StockRow {
  id: string;
  productId: string;
  posId: string | null;
  quantity: number;
}

interface StockPage {
  data: StockRow[];
  pagination: { total: number; limit: number; offset: number; hasMore: boolean };
}

export type StockStatus = 'out' | 'low' | 'ok';

/** Default low-stock threshold used by the API when a product has none. */
export const DEFAULT_LOW_STOCK_ALERT = 5;

/**
 * StockService
 * Holds the stock levels of the selected PoS. A product without any stock row
 * is untracked (unlimited); a row with quantity <= 0 means out of stock.
 */
@Injectable({ providedIn: 'root' })
export class StockService {
  private readonly log = inject(LoggerService).scope('stock');
  private httpClient = inject(HttpClient);
  private readonly API_URL = `${environment.apiUrl}/api`;
  private readonly PAGE_SIZE = 100;

  /** productId -> available quantity (only tracked products). */
  readonly levels = signal<Record<string, number>>({});

  /**
   * Loads stock for a PoS (rows of that PoS plus tenant-wide rows).
   * On failure the previous levels are kept: stock is advisory, the API
   * still enforces it when the order is confirmed.
   */
  fetchStock(tenantId: string, posId: string): Observable<Record<string, number>> {
    const page = (offset: number) =>
      this.httpClient.get<StockPage>(`${this.API_URL}/tenants/${tenantId}/stock`, {
        params: { limit: String(this.PAGE_SIZE), offset: String(offset) },
      });

    return page(0).pipe(
      expand((res) =>
        res?.pagination?.hasMore ? page(res.pagination.offset + this.PAGE_SIZE) : EMPTY
      ),
      reduce((rows: StockRow[], res) => rows.concat(Array.isArray(res?.data) ? res.data : []), []),
      map((rows) => {
        const levels: Record<string, number> = {};
        for (const row of rows) {
          if (row.posId !== null && row.posId !== posId) continue;
          levels[row.productId] = (levels[row.productId] ?? 0) + row.quantity;
        }
        return levels;
      }),
      tap((levels) => this.levels.set(levels)),
      catchError((error) => {
        this.log.warn('Failed to fetch stock', { error: String(error) });
        return of(this.levels());
      })
    );
  }

  /** Available units, or null when the product's stock is not tracked. */
  available(productId: string): number | null {
    const qty = this.levels()[productId];
    return qty === undefined ? null : Math.max(0, qty);
  }

  status(product: Pick<Product, 'id' | 'lowStockAlert'>): StockStatus | null {
    const qty = this.available(product.id);
    if (qty === null) return null;
    if (qty <= 0) return 'out';
    return qty <= (product.lowStockAlert ?? DEFAULT_LOW_STOCK_ALERT) ? 'low' : 'ok';
  }

  clear(): void {
    this.levels.set({});
  }
}
