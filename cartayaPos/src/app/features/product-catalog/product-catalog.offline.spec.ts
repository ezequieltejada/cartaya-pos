import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { StockService } from '../../core/services/stock.service';
import { createStockStub } from '../../../testing/stock-stub';

import { environment } from '../../../environments/environment';
import { memoryStorage } from '../../../testing/memory-storage';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { AuthService } from '../../core/services/auth.service';
import { CategoryService } from '../../core/services/category.service';
import { ImageCacheService } from '../../core/services/image-cache.service';
import { ModifierService } from '../../core/services/modifier.service';
import { NotificationService } from '../../core/services/notification.service';
import { OrderService } from '../../core/services/order.service';
import { PosService } from '../../core/services/pos.service';
import { ProductService } from '../../core/services/product.service';
import { SettingsService } from '../../core/services/settings.service';
import { StorageService } from '../../core/services/storage.service';
import { TenantService } from '../../core/services/tenant.service';
import { Printer } from '../../services/printer';
import { ProductCatalogPage } from './product-catalog.page';

describe('ProductCatalogPage opened without network', () => {
  const productsUrl = `${environment.apiUrl}/api/tenants/t-1/products`;
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it('shows the load error with a Retry action that fetches again', async () => {
    const notifications: SpyObj<NotificationService> = createSpyObj('NotificationService', {
      error: Promise.resolve(),
      warning: Promise.resolve(),
      dismiss: Promise.resolve(),
    });
    const tenant = createSpyObj<TenantService>('TenantService', { getCurrentTenantId: 't-1' });
    const category = Object.assign(createSpyObj('CategoryService', ['fetchCategories']), {
      sortedCategories: signal([]),
    });
    category.fetchCategories.mockReturnValue(of([]));

    TestBed.overrideComponent(ProductCatalogPage, { set: { template: '', imports: [], styles: [], styleUrls: [] } });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: StorageService, useValue: memoryStorage() },
        { provide: TenantService, useValue: tenant },
        { provide: ImageCacheService, useValue: createSpyObj('ImageCacheService', { preloadProductImages: Promise.resolve() }) },
        { provide: Router, useValue: createSpyObj('Router', ['navigate']) },
        { provide: NotificationService, useValue: notifications },
        { provide: CategoryService, useValue: category },
        { provide: PosService, useValue: createSpyObj('PosService', { getSelectedPos: { id: 'pos-1' } }) },
        { provide: SettingsService, useValue: createSpyObj('SettingsService', ['loadTenantSettings']) },
        { provide: AuthService, useValue: createSpyObj('AuthService', ['getCurrentUser']) },
        { provide: ModifierService, useValue: createSpyObj('ModifierService', ['fetchProductModifiers']) },
        { provide: OrderService, useValue: createSpyObj('OrderService', ['itemCount']) },
        { provide: StockService, useValue: createStockStub() },
        { provide: Printer, useValue: { isConnected: false, printerAvailable: signal(true) } },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
      ],
    });
    const fixture = TestBed.createComponent(ProductCatalogPage);
    const http = TestBed.inject(HttpTestingController);
    const dropProductsRequest = async () => {
      http
        .expectOne((request) => request.url === productsUrl)
        .error(new ProgressEvent('error'), { status: 0 });
      await settle();
      fixture.detectChanges();
    };

    fixture.detectChanges();
    await settle();
    await dropProductsRequest();

    expect(TestBed.inject(ProductService).products()).toEqual([]);
    expect(notifications.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        duration: 0,
        action: expect.objectContaining({ text: 'PRODUCT_GRID.RETRY_BUTTON' }),
      })
    );

    const options = notifications.error.mock.lastCall![1] as { action: { handler: () => void } };
    options.action.handler();
    await settle();

    await dropProductsRequest();
    http.verify();
  });
});
