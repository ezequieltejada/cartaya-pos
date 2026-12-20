import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import type * as SentryNs from '@sentry/capacitor';

import { ErrorReportingService, SENTRY_CLIENT } from './error-reporting.service';

function mockWithScope(
  first: unknown,
  second?: unknown
): unknown {
  const callback = typeof first === 'function'
    ? first as (scope: {
        setLevel: () => void;
        setTag: () => void;
        setContext: () => void;
      }) => unknown
    : second as (scope: {
        setLevel: () => void;
        setTag: () => void;
        setContext: () => void;
      }) => unknown;

  return callback({
    setLevel: () => undefined,
    setTag: () => undefined,
    setContext: () => undefined,
  });
}

describe('ErrorReportingService', () => {
  let service: ErrorReportingService;
  let Sentry: {
    captureMessage: jest.Mock;
    captureException: jest.Mock;
    addBreadcrumb: jest.Mock;
    withScope: jest.Mock;
    logger: Record<'debug' | 'info' | 'warn' | 'error', jest.Mock>;
  };

  beforeEach(() => {
    Sentry = {
      captureMessage: jest.fn(),
      captureException: jest.fn(),
      addBreadcrumb: jest.fn(),
      withScope: jest.fn().mockImplementation(mockWithScope),
      logger: {
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      },
    };
    TestBed.configureTestingModule({
      providers: [{ provide: SENTRY_CLIENT, useValue: Sentry as unknown as typeof SentryNs }],
    });
    service = TestBed.inject(ErrorReportingService);
  });

  afterEach(() => {
    service.restoreConsoleError();
  });

  it('should forward console.error messages to Sentry and preserve console output', () => {
    const originalConsoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const captureMessageSpy = Sentry.captureMessage;
    const withScopeSpy = Sentry.withScope;

    service.installConsoleErrorCapture();
    console.error('Order submission failed', { orderId: '123' });

    expect(originalConsoleErrorSpy).toHaveBeenCalledWith('Order submission failed', { orderId: '123' });
    expect(withScopeSpy).toHaveBeenCalled();
    expect(captureMessageSpy).toHaveBeenCalledWith('Order submission failed {"orderId":"123"}');
  });

  it('should record only a breadcrumb when console.error carries an unreachable-API error', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    service.installConsoleErrorCapture();
    console.error('[tenant] failed', new HttpErrorResponse({ status: 0, url: 'https://api.test/api/tenants' }));

    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ level: 'warning' }));
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('should forward Error instances from console.error as exceptions', () => {
    const captureExceptionSpy = Sentry.captureException;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const error = new Error('Printer offline');

    service.installConsoleErrorCapture();
    console.error('Print failed', error);

    expect(captureExceptionSpy).toHaveBeenCalledWith(error);
  });

  it('should capture handled exceptions with normalized errors', () => {
    const captureExceptionSpy = Sentry.captureException;

    service.captureHandledException({
      feature: 'order-summary',
      action: 'submit-order',
      error: 'API Error',
      extra: {
        posId: 'pos-1',
      },
    });

    expect(captureExceptionSpy).toHaveBeenCalledWith(expect.any(Error));
    expect((captureExceptionSpy.mock.lastCall![0] as Error).message).toBe('API Error');
  });

  it('should report HTTP errors by status and code, never the English message', () => {
    const scope = { setLevel: jest.fn(), setTag: jest.fn(), setContext: jest.fn() };
    Sentry.withScope.mockImplementation((cb: (s: typeof scope) => void) => cb(scope));

    service.captureHandledException({
      feature: 'order-summary',
      action: 'submit-order',
      error: new HttpErrorResponse({
        status: 403,
        error: { code: 'POS_NOT_ASSIGNED', message: 'English text' },
      }),
    });

    expect((Sentry.captureException.mock.lastCall![0] as Error).message).toBe('HTTP 403 POS_NOT_ASSIGNED');
    expect(scope.setContext).toHaveBeenCalledWith(
      'handled_exception',
      expect.objectContaining({ statusCode: 403, code: 'POS_NOT_ASSIGNED' })
    );
  });

  describe('captureLog', () => {
    it('should send a structured log with the scope and flat attributes', () => {
      service.captureLog('debug', 'printer', 'connect attempt', {
        address: 'AA:BB',
        retries: 2,
        printer: { name: 'P1' },
        failure: new Error('boom'),
      });

      expect(Sentry.logger.debug).toHaveBeenCalledWith('[printer] connect attempt', {
        scope: 'printer',
        address: 'AA:BB',
        retries: 2,
        printer: '{"name":"P1"}',
        failure: 'Error: boom',
      });
    });

    it('should route each level to its own logger method', () => {
      service.captureLog('warn', 'printer', 'probe failed');
      service.captureLog('error', 'printer', 'connect failed');

      expect(Sentry.logger.warn).toHaveBeenCalledTimes(1);
      expect(Sentry.logger.error).toHaveBeenCalledTimes(1);
    });
  });
});
