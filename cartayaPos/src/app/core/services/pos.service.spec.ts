import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { Pos } from '../models/pos.model';
import { AuthService } from './auth.service';
import { PosService } from './pos.service';
import { StorageService } from './storage.service';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';

describe('PosService', () => {
  let service: PosService;
  let httpMock: HttpTestingController;
  let storageService: SpyObj<StorageService>;
  let authService: SpyObj<AuthService>;

  const mockPosList: Pos[] = [
    {
      id: 'pos-1',
      name: 'Main Store',
      slug: 'main-store',
      location: '123 Main St',
      settings: null,
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    },
    {
      id: 'pos-2',
      name: 'Downtown Location',
      slug: 'downtown',
      location: '456 Oak Ave',
      settings: null,
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    },
  ];

  beforeEach(() => {
    const storageSpy = createSpyObj<StorageService>('StorageService', ['set', 'get', 'remove', 'clear']);
    const authSpy = createSpyObj<AuthService>('AuthService', [
      'login',
      'logout',
      'checkSession',
      'clearSession',
      'getCurrentUser',
      'getIsAuthenticated',
    ]);

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        PosService,
        { provide: StorageService, useValue: storageSpy },
        { provide: AuthService, useValue: authSpy },
      ],
    });

    service = TestBed.inject(PosService);
    httpMock = TestBed.inject(HttpTestingController);
    storageService = TestBed.inject(StorageService) as SpyObj<StorageService>;
    authService = TestBed.inject(AuthService) as SpyObj<AuthService>;
    authService.getCurrentUser.mockReturnValue({ id: 'user-1' } as any);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('fetchAvailablePos', () => {
    it('should fetch PoS locations and update signal', (done) => {
      const tenantId = 'tenant-123';

      service.fetchAvailablePos(tenantId).subscribe((posList) => {
        expect(posList).toEqual(mockPosList);
        expect(service.availablePos()).toEqual(mockPosList);
        expect(service.isLoading()).toBe(false);
        done();
      });

      const req = httpMock.expectOne(`${environment.apiUrl}/api/tenants/${tenantId}/pos`);
      expect(req.request.method).toBe('GET');
      req.flush({ data: mockPosList });
    });

    it('should set isLoading during fetch', (done) => {
      const tenantId = 'tenant-123';

      expect(service.isLoading()).toBe(false);

      const subscription = service.fetchAvailablePos(tenantId).subscribe(() => {
        expect(service.isLoading()).toBe(false);
        subscription.unsubscribe();
        done();
      });

      expect(service.isLoading()).toBe(true);

      const req = httpMock.expectOne(`${environment.apiUrl}/api/tenants/${tenantId}/pos`);
      req.flush({ data: mockPosList });
    });

    it('should handle fetch errors gracefully', (done) => {
      const tenantId = 'tenant-123';

      service.fetchAvailablePos(tenantId).subscribe((posList) => {
        expect(posList).toEqual([]);
        expect(service.isLoading()).toBe(false);
        done();
      });

      const req = httpMock.expectOne(`${environment.apiUrl}/api/tenants/${tenantId}/pos`);
      req.error(new ErrorEvent('Network error'));
    });
  });

  describe('selectPos', () => {
    it('should set selectedPos signal and persist to storage', async () => {
      storageService.set.mockReturnValue(Promise.resolve());

      await service.selectPos(mockPosList[0]);

      expect(service.selectedPos()).toEqual(mockPosList[0]);
      expect(storageService.set).toHaveBeenCalledWith(
        'selectedPos:user-1',
        mockPosList[0]
      );
    });

    it('should update selectedPos when different PoS is selected', async () => {
      storageService.set.mockReturnValue(Promise.resolve());

      await service.selectPos(mockPosList[0]);
      expect(service.selectedPos()).toEqual(mockPosList[0]);

      await service.selectPos(mockPosList[1]);
      expect(service.selectedPos()).toEqual(mockPosList[1]);
      expect(storageService.set).toHaveBeenCalledTimes(2);
    });

    it('should not persist when there is no logged-in user', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.set.mockReturnValue(Promise.resolve());

      await service.selectPos(mockPosList[0]);

      expect(service.selectedPos()).toEqual(mockPosList[0]);
      expect(storageService.set).not.toHaveBeenCalled();
    });
  });

  describe('clearSelection', () => {
    it('should clear selectedPos and remove from storage', async () => {
      service.selectedPos.set(mockPosList[0]);
      storageService.remove.mockReturnValue(Promise.resolve());

      await service.clearSelection();

      expect(service.selectedPos()).toBeNull();
      expect(storageService.remove).toHaveBeenCalledWith('selectedPos:user-1');
    });

    it('should empty availablePos and selectedPos when a user is logged in', async () => {
      service.availablePos.set(mockPosList);
      service.selectedPos.set(mockPosList[0]);
      storageService.remove.mockReturnValue(Promise.resolve());

      await service.clearSelection();

      expect(service.availablePos()).toEqual([]);
      expect(service.selectedPos()).toBeNull();
    });

    it('should empty availablePos even when there is no logged-in user', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      service.availablePos.set(mockPosList);
      service.selectedPos.set(mockPosList[0]);

      await service.clearSelection();

      expect(service.availablePos()).toEqual([]);
      expect(service.selectedPos()).toBeNull();
      expect(storageService.remove).not.toHaveBeenCalled();
    });
  });

  describe('restoreSelectedPos', () => {
    it('should restore the saved PoS from the user-scoped key', async () => {
      storageService.get.mockResolvedValue(mockPosList[1]);

      await service.restoreSelectedPos();

      expect(storageService.get).toHaveBeenCalledWith('selectedPos:user-1');
      expect(service.selectedPos()).toEqual(mockPosList[1]);
    });

    it('should not restore when there is no logged-in user', async () => {
      authService.getCurrentUser.mockReturnValue(null);

      await service.restoreSelectedPos();

      expect(storageService.get).not.toHaveBeenCalled();
      expect(service.selectedPos()).toBeNull();
    });
  });

  describe('getSelectedPos', () => {
    it('should return currently selected PoS', () => {
      service.selectedPos.set(mockPosList[0]);
      expect(service.getSelectedPos()).toEqual(mockPosList[0]);
    });

    it('should return null if no PoS selected', () => {
      service.selectedPos.set(null);
      expect(service.getSelectedPos()).toBeNull();
    });
  });

  describe('availablePos signal', () => {
    it('should start empty', () => {
      expect(service.availablePos()).toEqual([]);
    });

    it('should update when PoS are fetched', (done) => {
      const tenantId = 'tenant-123';

      service.fetchAvailablePos(tenantId).subscribe(() => {
        expect(service.availablePos()).toEqual(mockPosList);
        done();
      });

      const req = httpMock.expectOne(`${environment.apiUrl}/api/tenants/${tenantId}/pos`);
      req.flush({ data: mockPosList });
    });
  });
});
