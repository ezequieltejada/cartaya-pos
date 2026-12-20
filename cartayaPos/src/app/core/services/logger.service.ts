import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ErrorReportingService } from './error-reporting.service';

export interface ScopedLogger {
  /** Diagnostic detail. Development only: console + breadcrumb. Silent in production. */
  trace(message: string, data?: Record<string, unknown>): void;
  /** Recoverable problem. Same destinations as `trace`. */
  warn(message: string, data?: unknown): void;
  /** Failure. Always logged; reported as one Rustrak issue per `[scope] message` (details in tags/context). */
  error(message: string, error?: unknown, data?: Record<string, unknown>): void;
}

/**
 * Central logging policy:
 * - development: traces and warnings go to the console and become breadcrumbs (never issues);
 * - production: only errors (console + Rustrak issue).
 *
 * Messages must be static strings; put variable values in `data` so Rustrak groups repeated
 * events instead of creating one issue per value.
 */
@Injectable({ providedIn: 'root' })
export class LoggerService {
  private readonly reporting = inject(ErrorReportingService);

  scope(name: string): ScopedLogger {
    const tag = `[${name}]`;
    const verbose = !environment.production;

    return {
      trace: (message, data) => {
        if (!verbose) {
          return;
        }
        console.debug(tag, message, ...(data ? [data] : []));
        this.reporting.captureLog('debug', name, message, data);
      },
      warn: (message, data) => {
        if (!verbose) {
          return;
        }
        console.warn(tag, message, ...(data !== undefined ? [data] : []));
        this.reporting.captureLog('warn', name, message, data === undefined ? {} : { detail: data });
      },
      error: (message, error, data) => {
        this.reporting.logError(
          [tag, message, ...(error !== undefined ? [error] : []), ...(data ? [data] : [])],
          name,
          message,
          error,
          data
        );
      },
    };
  }
}
