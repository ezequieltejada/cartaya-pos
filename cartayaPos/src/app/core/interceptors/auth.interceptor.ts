import {
    HttpErrorResponse,
    HttpEvent,
    HttpHandlerFn,
    HttpInterceptorFn,
    HttpRequest
} from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NotificationService } from '../services/notification.service';
import { TranslateService } from '@ngx-translate/core';
import { AsyncSubject, Observable, throwError } from 'rxjs';
import { catchError, finalize, switchMap, tap } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { isTransientError } from '../utils/transient-error';

/**
 * Outcome of the token refresh in progress (null when none)
 * Prevents multiple simultaneous refresh requests
 */
let pendingRefresh: AsyncSubject<string> | null = null;

/**
 * HTTP Interceptor for authentication
 * - Adds Authorization: Bearer <token> header to all API requests
 * - Intercepts 401 responses and attempts token refresh
 * - Clears auth state on session expiration
 * - Supports iOS mobile apps (no cookie dependency)
 */
export const authInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn
): Observable<HttpEvent<unknown>> => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const notifications = inject(NotificationService);
  const injector = inject(Injector);

  // Skip auth header for auth endpoints (login, refresh, etc.)
  const isAuthEndpoint = req.url.includes('/auth/sign-in') || 
                         req.url.includes('/auth/sign-up') ||
                         req.url.includes('/auth/refresh-token');

  // Clone request with Authorization header if token exists
  let authReq = req;
  const token = authService.getAccessToken();

  if (token && !isAuthEndpoint) {
    authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && !isAuthEndpoint) {
        // Access token expired, attempt to refresh
        return handle401Error(authReq, next, authService, router, notifications, injector);
      }

      return throwError(() => error);
    })
  );
};

/**
 * Handle 401 errors by attempting to refresh the access token
 * Uses a queue system to prevent multiple refresh requests
 */
function handle401Error(
  req: HttpRequest<unknown>,
  next: HttpHandlerFn,
  authService: AuthService,
  router: Router,
  notifications: NotificationService,
  injector: Injector
): Observable<HttpEvent<unknown>> {
  const retryWith = (token: string): Observable<HttpEvent<unknown>> =>
    next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));

  // Token refresh in progress: wait for its outcome
  if (pendingRefresh) {
    return pendingRefresh.pipe(switchMap(retryWith));
  }

  if (!authService.getRefreshToken()) {
    // No refresh token available, clear session
    authService.clearSession();
    showSessionExpiredToast(notifications, injector);
    router.navigate(['/auth/login'], { replaceUrl: true });
    return throwError(() => new Error('No refresh token available'));
  }

  const refresh = new AsyncSubject<string>();
  pendingRefresh = refresh;

  return authService.refreshAccessToken().pipe(
    tap({
      next: (tokens) => {
        pendingRefresh = null;
        refresh.next(tokens.accessToken);
        refresh.complete();
      },
      error: (error) => {
        pendingRefresh = null;
        refresh.error(error);
      },
    }),
    finalize(() => {
      // Still pending here means the caller gave up before the refresh answered
      if (pendingRefresh === refresh) {
        pendingRefresh = null;
        refresh.error(new Error('Token refresh cancelled'));
      }
    }),
    switchMap((tokens) => retryWith(tokens.accessToken)),
    catchError((error) => {
      // A rejection ends the session; an unreachable API does not
      if (!isTransientError(error)) {
        authService.clearSession();
        showSessionExpiredToast(notifications, injector);
        router.navigate(['/auth/login'], { replaceUrl: true });
      }
      return throwError(() => error);
    })
  );
}

/**
 * Show toast notification for session expiration
 */
function showSessionExpiredToast(notifications: NotificationService, injector: Injector): void {
  void notifications.warning(injector.get(TranslateService).instant('API_ERRORS.SESSION_EXPIRED'));
}
