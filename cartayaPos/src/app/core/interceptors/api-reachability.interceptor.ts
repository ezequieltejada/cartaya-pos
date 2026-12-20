import { HttpErrorResponse, HttpHandlerFn, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs/operators';

import { environment } from '../../../environments/environment';
import { NetworkService } from '../services/network.service';
import { isUnreachableError } from '../utils/transient-error';

/**
 * Tracks whether the API answers. Status 0 (no response) flips the single app-wide
 * "server unreachable" state; any response from the API clears it.
 */
export const apiReachabilityInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => {
  if (!req.url.startsWith(environment.apiUrl)) {
    return next(req);
  }
  const network = inject(NetworkService);
  return next(req).pipe(
    tap({
      next: (event) => {
        if (event.type !== 0) {
          network.markApiReachable();
        }
      },
      error: (error: unknown) => {
        if (isUnreachableError(error)) {
          network.markApiUnreachable();
        } else if (error instanceof HttpErrorResponse) {
          network.markApiReachable();
        }
      },
    })
  );
};
