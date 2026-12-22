import { of } from 'rxjs';
import { StockService } from '../app/core/services/stock.service';
import { createSpyObj, SpyObj } from './spy-obj';

/** StockService mock where no product has tracked stock (everything orderable). */
export function createStockStub(): SpyObj<StockService> {
  return createSpyObj<StockService>('StockService', {
    fetchStock: of({}),
    available: null,
    status: null,
    setAvailable: undefined,
  });
}
