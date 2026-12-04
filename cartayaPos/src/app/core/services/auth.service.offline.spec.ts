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
import { TimeoutError, throwError } from 'rxjs';

const API = `${environment.apiUrl}/api`;
const SESSION = `${API}/auth/get-session`;
const REFRESH = `${API}/auth/refresh-token`;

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

  const tokens = { access_token: 'token-1', refresh_token: 'token-1' };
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

    it.each([401, 403])('signs out on 401 when the refresh is rejected with %i', fakeAsync((refreshCode: number) => {
      setup(signedIn);
      const outcome = startCheck();

      fail(SESSION, 401);
      fail(REFRESH, refreshCode);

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

  describe('token refresh', () => {
    function expectSessionKept(): void {
      expect(service.getAccessToken()).toBe('token-1');
      expect(service.getRefreshToken()).toBe('token-1');
      expect(storage.data.get('access_token')).toBe('token-1');
      expect(storage.data.get('refresh_token')).toBe('token-1');
      expect(storage.data.get('currentUser')).toEqual(cachedUser);
      expect(router.navigate).not.toHaveBeenCalled();
      expect(notifications.warning).not.toHaveBeenCalled();
      expect(notifications.error).not.toHaveBeenCalled();
    }

    function requestThatNeedsRefresh(extra: HttpInterceptorFn[] = []) {
      setup(signedIn, extra);
      void service.loadTokensFromStorage();
      tick();
      service.currentUser.set(cachedUser);
      const outcome: { error?: { status?: number } } = {};
      TestBed.inject(HttpClient)
        .get(`${API}/tenants`)
        .subscribe({ error: (error) => (outcome.error = error) });
      fail(`${API}/tenants`, 401);
      return outcome;
    }

    it.each([0, 408, 429, 500, 503])('keeps the session when the refresh fails with status %i', fakeAsync((code: number) => {
      const outcome = requestThatNeedsRefresh();

      fail(REFRESH, code);

      expect(outcome.error?.status).toBe(code);
      expect(service.currentUser()).toEqual(cachedUser);
      expectSessionKept();
    }));

    it('keeps the session when the refresh fails with a TimeoutError', fakeAsync(() => {
      const refreshTimesOut: HttpInterceptorFn = (req, next) =>
        req.url === REFRESH ? throwError(() => new TimeoutError()) : next(req);

      const outcome = requestThatNeedsRefresh([refreshTimesOut]);
      tick();

      expect(outcome.error).toBeInstanceOf(TimeoutError);
      expect(service.currentUser()).toEqual(cachedUser);
      expectSessionKept();
    }));

    /** Two requests rejected with 401: the first starts the refresh, the second waits for it. */
    function twoRequestsNeedingOneRefresh() {
      const outcomes = [{}, {}] as { body?: unknown; error?: unknown }[];
      const client = TestBed.inject(HttpClient);
      outcomes.forEach((outcome, index) =>
        client.get(`${API}/queued/${index}`).subscribe({
          next: (body) => (outcome.body = body),
          error: (error) => (outcome.error = error),
        })
      );
      fail(`${API}/queued/0`, 401);
      fail(`${API}/queued/1`, 401);
      return outcomes;
    }

    function signedInWithTokensLoaded(): void {
      setup(signedIn);
      void service.loadTokensFromStorage();
      tick();
      service.currentUser.set(cachedUser);
    }

    it.each([0, 408, 429, 503, 401, 403])(
      'errors the requests waiting on a refresh that fails with status %i',
      fakeAsync((code: number) => {
        signedInWithTokensLoaded();
        const [first, queued] = twoRequestsNeedingOneRefresh();

        fail(REFRESH, code);

        expect(first.error).toBeDefined();
        expect(queued.error).toBeDefined();
      })
    );

    it('can refresh again, for waiting requests too, after a transient refresh failure', fakeAsync(() => {
      signedInWithTokensLoaded();
      twoRequestsNeedingOneRefresh();
      fail(REFRESH, 503);

      const outcomes = twoRequestsNeedingOneRefresh();
      http.expectOne(REFRESH).flush(null, { headers: { 'set-auth-token': 'token-2' } });
      tick();
      for (const request of http.match((r) => r.url.startsWith(`${API}/queued/`))) {
        expect(request.request.headers.get('Authorization')).toBe('Bearer token-2');
        request.flush({ ok: true });
      }
      tick();

      expect(outcomes).toEqual([{ body: { ok: true } }, { body: { ok: true } }]);
    }));

    it.each([400, 401, 403])('ends the session when the refresh is rejected with %i', fakeAsync((code: number) => {
      requestThatNeedsRefresh();

      fail(REFRESH, code);

      expect(service.currentUser()).toBeNull();
      expect(storage.data.has('access_token')).toBe(false);
      expect(storage.data.has('currentUser')).toBe(false);
      expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], { replaceUrl: true });
    }));

    it.each([0, 503])(
      'restores the stored user when get-session is 401 and the refresh fails with status %i',
      fakeAsync((code: number) => {
        setup(signedIn);
        const outcome = startCheck();

        fail(SESSION, 401);
        fail(REFRESH, code);

        expect(outcome).toEqual({ user: cachedUser });
        expectSessionKept();
      })
    );

    it('starts a new refresh after the startup timeout abandoned an unanswered one', fakeAsync(() => {
      setup(signedIn);
      const startup = startCheck();
      fail(SESSION, 401);
      http.expectOne(REFRESH);
      tick(8000);
      expect(startup).toEqual({ user: cachedUser });

      TestBed.inject(HttpClient)
        .get(`${API}/tenants`)
        .subscribe({ error: () => undefined });
      fail(`${API}/tenants`, 401);

      const refreshes = http.match(REFRESH);
      expect(refreshes.filter((request) => !request.cancelled)).toHaveLength(1);
    }));
  });
});
