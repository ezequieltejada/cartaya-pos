import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';

import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import { AuthService } from '../services/auth.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let httpClient: HttpClient;
  let httpMock: HttpTestingController;
  let authService: SpyObj<AuthService>;
  let router: SpyObj<Router>;
  let toastController: SpyObj<ToastController>;

  beforeEach(() => {
    const authServiceSpy = createSpyObj('AuthService', [
      'getAccessToken',
      'clearSession',
    ]);
    authServiceSpy.getAccessToken.mockReturnValue('access-1');
    authServiceSpy.clearSession.mockReturnValue(Promise.resolve());

    const routerSpy = createSpyObj('Router', ['navigate']);

    const toastSpy = createSpyObj('ToastController', ['create']);
    toastSpy.create.mockReturnValue(Promise.resolve(createSpyObj('Toast', ['present'])));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: authServiceSpy },
        { provide: Router, useValue: routerSpy },
        { provide: ToastController, useValue: toastSpy },
        { provide: TranslateService, useValue: { instant: (key: string) => key } },
      ],
    });

    httpClient = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    authService = TestBed.inject(AuthService) as SpyObj<AuthService>;
    router = TestBed.inject(Router) as SpyObj<Router>;
    toastController = TestBed.inject(ToastController) as SpyObj<ToastController>;
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should add the Bearer token to API requests', () => {
    httpClient.get('/test').subscribe();

    const req = httpMock.expectOne('/test');
    expect(req.request.headers.get('Authorization')).toBe('Bearer access-1');
    req.flush({});
  });

  it('should not add the token to auth endpoints', () => {
    httpClient.post('/api/auth/sign-in/email', {}).subscribe();

    const req = httpMock.expectOne('/api/auth/sign-in/email');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('should pass successful requests through', (done) => {
    httpClient.get('/test').subscribe((body) => {
      expect(body).toEqual({ ok: true });
      done();
    });

    httpMock.expectOne('/test').flush({ ok: true });
  });

  it('should pass non-401 errors through without touching the session', (done) => {
    httpClient.get('/test').subscribe({
      next: () => done(new Error('should have errored')),
      error: (error) => {
        expect(error.status).toBe(500);
        expect(authService.clearSession).not.toHaveBeenCalled();
        done();
      },
    });

    httpMock.expectOne('/test').flush({}, { status: 500, statusText: 'Server Error' });
  });

  it('should not end the session when a sign-in attempt itself returns 401', (done) => {
    httpClient.post('/api/auth/sign-in/email', {}).subscribe({
      next: () => done(new Error('should have errored')),
      error: (error) => {
        expect(error.status).toBe(401);
        expect(authService.clearSession).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        done();
      },
    });

    httpMock
      .expectOne('/api/auth/sign-in/email')
      .flush({ code: 'INVALID_CREDENTIALS' }, { status: 401, statusText: 'Unauthorized' });
  });

  it('should clear the token and user, warn with a translated toast and go to /auth/login on 401', (done) => {
    httpClient.get('/test').subscribe({
      next: () => done(new Error('should have errored')),
      error: (error) => {
        expect(error.status).toBe(401);
        expect(authService.clearSession).toHaveBeenCalledTimes(1);
        expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], { replaceUrl: true });
        expect(toastController.create).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'API_ERRORS.SESSION_EXPIRED' })
        );
        done();
      },
    });

    httpMock.expectOne('/test').flush({}, { status: 401, statusText: 'Unauthorized' });
  });

  it('should not end the session again for a 401 after the token was already cleared', (done) => {
    authService.getAccessToken.mockReturnValueOnce('access-1').mockReturnValue(null);

    httpClient.get('/test').subscribe({
      next: () => done(new Error('should have errored')),
      error: () => {
        expect(authService.clearSession).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        done();
      },
    });

    httpMock.expectOne('/test').flush({}, { status: 401, statusText: 'Unauthorized' });
  });
});
