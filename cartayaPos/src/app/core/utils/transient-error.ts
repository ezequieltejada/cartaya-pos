import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

/**
 * True when a request failed because the API could not answer (offline,
 * timeout, rate limit, server error), so it says nothing about the session.
 */
export function isTransientError(error: unknown): boolean {
  if (error instanceof TimeoutError) {
    return true;
  }
  if (!(error instanceof HttpErrorResponse)) {
    return false;
  }
  const { status } = error;
  return status === 0 || status === 408 || status === 429 || (status >= 500 && status < 600);
}

/** True when the request got no response at all (API down, DNS, CORS block, no connection). */
export function isUnreachableError(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 0;
}
