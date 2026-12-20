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
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';

/**
 * HTTP Interceptor for authentication
 * - Adds Authorization: Bearer <token> header to all API requests
 * - On a 401 (session expired or revoked) clears the auth state and goes to login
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

  // Skip auth header for auth endpoints (login, sign-up)
  const isAuthEndpoint = req.url.includes('/auth/sign-in') || req.url.includes('/auth/sign-up');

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
      // The token is the session: a 401 means it expired or was revoked. Only the request that
      // carried the current token ends the session, so parallel 401s don't repeat the toast.
      if (error.status === 401 && !isAuthEndpoint && token && authService.getAccessToken() === token) {
        void authService.clearSession();
        showSessionExpiredToast(notifications, injector);
        router.navigate(['/auth/login'], { replaceUrl: true });
      }

      return throwError(() => error);
    })
  );
};

/**
 * Show toast notification for session expiration
 */
function showSessionExpiredToast(notifications: NotificationService, injector: Injector): void {
  void notifications.warning(injector.get(TranslateService).instant('API_ERRORS.SESSION_EXPIRED'));
}
