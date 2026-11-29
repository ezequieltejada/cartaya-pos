import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoadingController, ToastController } from '@ionic/angular/standalone';
import { NetworkService } from '../../core/services/network.service';
import { OrderQueueService } from '../../core/services/order-queue.service';
import { SyncCoordinatorService } from '../../core/services/sync-coordinator.service';
import { OrderQueuePage } from './order-queue.page';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('OrderQueuePage', () => {
  let component: OrderQueuePage;
  let fixture: ComponentFixture<OrderQueuePage>;
  let syncCoordinator: SpyObj<SyncCoordinatorService>;
  let networkService: SpyObj<NetworkService>;

  beforeEach(async () => {
    const queueServiceSpy = createSpyObj<OrderQueueService>('OrderQueueService', ['retryAll', 'retryOne', 'remove'], {
      totalQueueSize: jest.fn().mockReturnValue(0),
      pendingCount: jest.fn().mockReturnValue(0),
      outOfSyncCount: jest.fn().mockReturnValue(0),
      queuedOrders: jest.fn().mockReturnValue([]),
    });
    const syncCoordinatorSpy = createSpyObj<SyncCoordinatorService>('SyncCoordinatorService', ['syncQueue'], {
      syncState: jest.fn().mockReturnValue({ isSyncing: false, lastSyncAt: null, lastSyncResult: null }),
    });
    const networkServiceSpy = createSpyObj<NetworkService>('NetworkService', ['getIsOnline'], {
      isOnline: jest.fn().mockReturnValue(true),
    });
    const loadingCtrlSpy = createSpyObj('LoadingController', ['create']);
    const toastCtrlSpy = createSpyObj('ToastController', ['create']);

    await TestBed.configureTestingModule({
      imports: [OrderQueuePage, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: OrderQueueService, useValue: queueServiceSpy },
        { provide: SyncCoordinatorService, useValue: syncCoordinatorSpy },
        { provide: NetworkService, useValue: networkServiceSpy },
        { provide: LoadingController, useValue: loadingCtrlSpy },
        { provide: ToastController, useValue: toastCtrlSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrderQueuePage);
    component = fixture.componentInstance;
    syncCoordinator = TestBed.inject(SyncCoordinatorService) as SpyObj<SyncCoordinatorService>;
    networkService = TestBed.inject(NetworkService) as SpyObj<NetworkService>;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('getStatusColor', () => {
    it('should return warning for pending', () => {
      expect(component.getStatusColor('pending')).toBe('warning');
    });

    it('should return primary for syncing', () => {
      expect(component.getStatusColor('syncing')).toBe('primary');
    });

    it('should return danger for out-of-sync', () => {
      expect(component.getStatusColor('out-of-sync')).toBe('danger');
    });

    it('should return success for synced', () => {
      expect(component.getStatusColor('synced')).toBe('success');
    });
  });

  describe('formatDate', () => {
    it('should format ISO date string', () => {
      const isoDate = '2025-11-13T12:00:00Z';
      const result = component.formatDate(isoDate);
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
    });
  });

  describe('handleRefresh', () => {
    it('should call syncQueue when online', async () => {
      networkService.getIsOnline.mockReturnValue(true);
      const event = { target: { complete: jest.fn() } };

      await component.handleRefresh(event);

      expect(syncCoordinator.syncQueue).toHaveBeenCalled();
      expect(event.target.complete).toHaveBeenCalled();
    });

    it('should not call syncQueue when offline', async () => {
      networkService.getIsOnline.mockReturnValue(false);
      const event = { target: { complete: jest.fn() } };

      await component.handleRefresh(event);

      expect(syncCoordinator.syncQueue).not.toHaveBeenCalled();
      expect(event.target.complete).toHaveBeenCalled();
    });
  });
});
