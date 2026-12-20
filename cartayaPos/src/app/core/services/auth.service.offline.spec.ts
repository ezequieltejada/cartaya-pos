import { HttpClient, HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router } from '@angular/router';

import { environment } from '../../../environments/environment';
import { memoryStorage } from '../../../testing/memory-storage';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { apiErrorInterceptor } from '../interceptors/api-error.interceptor';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { User } from '../models/user.model';
import { AuthService } from './auth.service';
import { ImageCacheService } from './image-cache.service';
import { NotificationService } from './notification.service';
import { ProductService } from './product.service';
import { StorageService } from './storage.service';
import { TenantService } from './tenant.service';
import { TranslateService } from '@ngx-translate/core';

const API = `${environment.apiUrl}/api`;
const SESSION = `${API}/auth/get-session`;

describe('AuthService without a reachable API', () => {
  const user = (name: string): User => ({
    id: 'user-1',
    email: 'cashier@example.com',
    name,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
  });
  const cachedUser = user('Cached');

  let service: AuthService;
  let http: HttpTestingController;
  let storage: ReturnType<typeof memoryStorage>;
  let router: SpyObj<Router>;
  let notifications: SpyObj<NotificationService>;

  function setup(stored: Record<string, unknown>, extra: HttpInterceptorFn[] = []): void {
    storage = memoryStorage(stored);
    router = createSpyObj('Router', ['navigate']);
    notifications = createSpyObj('NotificationService', ['warning', 'error']);
    const tenant = createSpyObj<TenantService>('TenantService', ['clearSelection']);
    tenant.clearSelection.mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor, apiErrorInterceptor, ...extra])),
        provideHttpClientTesting(),
        { provide: StorageService, useValue: storage },
        { provide: TenantService, useValue: tenant },
        { provide: ProductService, useValue: createSpyObj('ProductService', ['clearCache']) },
        { provide: ImageCacheService, useValue: createSpyObj('ImageCacheService', ['clearCache']) },
        { provide: Router, useValue: router },
        { provide: NotificationService, useValue: notifications },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  }

  const tokens = { access_token: 'token-1' };
  const signedIn = { ...tokens, currentUser: cachedUser };
  const status = (code: number) => ({ status: code, statusText: `status ${code}` });

  /** Starts checkSession and runs until the get-session request is in flight. */
  function startCheck() {
    const outcome: { user?: User | null; failed?: unknown } = {};
    service.checkSession().subscribe({
      next: (value) => (outcome.user = value),
      error: (error) => (outcome.failed = error),
    });
    tick();
    return outcome;
  }

  function fail(url: string, code: number): void {
    const request = http.expectOne(url);
    if (code === 0) {
      request.error(new ProgressEvent('error'), status(0));
    } else {
      request.flush({}, status(code));
    }
    tick();
  }

  afterEach(() => http.verify({ ignoreCancelled: true }));

  describe.each([0, 408, 429, 500, 502, 503, 504])('when get-session fails with status %i', (code) => {
    it('restores the stored user and keeps the session', fakeAsync(() => {
      setup(signedIn);
      const outcome = startCheck();

      fail(SESSION, code);

      expect(outcome).toEqual({ user: cachedUser });
      expect(service.currentUser()).toEqual(cachedUser);
      expect(service.isLoading()).toBe(false);
      expect(storage.data.get('access_token')).toBe('token-1');
      expect(storage.data.get('currentUser')).toEqual(cachedUser);
    }));

    it('is signed out when no user is stored', fakeAsync(() => {
      setup(tokens);
      const outcome = startCheck();

      fail(SESSION, code);

      expect(outcome).toEqual({ user: null });
      expect(service.currentUser()).toBeNull();
      expect(service.isLoading()).toBe(false);
    }));
  });

  describe('when get-session does not answer', () => {
    it('restores the stored user after 8 seconds', fakeAsync(() => {
      setup(signedIn);
      const outcome = startCheck();
      const request = http.expectOne(SESSION);

      tick(8000);

      expect(outcome).toEqual({ user: cachedUser });
      expect(service.currentUser()).toEqual(cachedUser);
      expect(service.isLoading()).toBe(false);
      expect(request.cancelled).toBe(true);
    }));

    it('is signed out after 8 seconds when no user is stored', fakeAsync(() => {
      setup(tokens);
      const outcome = startCheck();
      http.expectOne(SESSION);

      tick(8000);

      expect(outcome).toEqual({ user: null });
      expect(service.isLoading()).toBe(false);
    }));

    it('still uses an answer that arrives just before 8 seconds', fakeAsync(() => {
      setup(signedIn);
      const outcome = startCheck();
      const request = http.expectOne(SESSION);

      tick(7999);
      request.flush({ user: user('Fresh') });
      tick();

      expect(outcome).toEqual({ user: user('Fresh') });
    }));
  });

  describe('when the API rejects the session', () => {
    function expectSignedOut(outcome: { user?: User | null }): void {
      expect(outcome).toEqual({ user: null });
      expect(service.currentUser()).toBeNull();
      expect(service.getAccessToken()).toBeNull();
      expect(storage.data.has('access_token')).toBe(false);
      expect(storage.data.has('refresh_token')).toBe(false);
      expect(storage.data.has('currentUser')).toBe(false);
    }

    it('signs out on 401 and purges the legacy refresh token', fakeAsync(() => {
      setup({ ...signedIn, refresh_token: 'token-1' });
      const outcome = startCheck();

      fail(SESSION, 401);

      expectSignedOut(outcome);
    }));

    it('signs out and forgets the stored session on 403', fakeAsync(() => {
      setup(signedIn);
      const outcome = startCheck();

      fail(SESSION, 403);

      expectSignedOut(outcome);
    }));

    it.each([
      ['a null body', null],
      ['{ user: null }', { user: null }],
    ])('signs out and forgets the stored session on 200 with %s', fakeAsync((_label: string, body: { user: null } | null) => {
      setup(signedIn);
      const outcome = startCheck();

      http.expectOne(SESSION).flush(body);
      tick();

      expectSignedOut(outcome);
    }));
  });

  it('rewrites the stored user after a successful get-session', fakeAsync(() => {
    setup(signedIn);
    startCheck();

    http.expectOne(SESSION).flush({ user: user('Fresh') });
    tick();

    expect(storage.data.get('currentUser')).toEqual(user('Fresh'));
  }));

  it('ends the session and goes to login when a request is rejected with 401', fakeAsync(() => {
    setup(signedIn);
    void service.loadTokensFromStorage();
    tick();
    service.currentUser.set(cachedUser);
    const outcome: { error?: { status?: number } } = {};
    TestBed.inject(HttpClient)
      .get(`${API}/tenants`)
      .subscribe({ error: (error) => (outcome.error = error) });

    fail(`${API}/tenants`, 401);

    expect(outcome.error?.status).toBe(401);
    expect(service.currentUser()).toBeNull();
    expect(service.getAccessToken()).toBeNull();
    expect(storage.data.has('access_token')).toBe(false);
    expect(storage.data.has('currentUser')).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], { replaceUrl: true });
  }));
});
