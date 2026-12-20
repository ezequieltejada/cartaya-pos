import { HttpErrorResponse, HttpHandlerFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { NetworkService } from '../services/network.service';
import { apiReachabilityInterceptor } from './api-reachability.interceptor';

describe('apiReachabilityInterceptor', () => {
  const network = { markApiReachable: jest.fn(), markApiUnreachable: jest.fn() };
  const api = new HttpRequest('GET', `${environment.apiUrl}/api/tenants`);

  const run = (req: HttpRequest<unknown>, next: HttpHandlerFn) =>
    TestBed.runInInjectionContext(() => firstValueFrom(apiReachabilityInterceptor(req, next))).catch((e: unknown) => e);

  beforeEach(() => {
    jest.clearAllMocks();
    TestBed.configureTestingModule({ providers: [{ provide: NetworkService, useValue: network }] });
  });

  it('marks the api unreachable on status 0', async () => {
    await run(api, (() => throwError(() => new HttpErrorResponse({ status: 0 }))) as HttpHandlerFn);
    expect(network.markApiUnreachable).toHaveBeenCalledTimes(1);
  });

  it('marks the api reachable on a response, including an http error', async () => {
    await run(api, (() => of(new HttpResponse({ status: 200 }))) as HttpHandlerFn);
    await run(api, (() => throwError(() => new HttpErrorResponse({ status: 500 }))) as HttpHandlerFn);
    expect(network.markApiReachable).toHaveBeenCalledTimes(2);
    expect(network.markApiUnreachable).not.toHaveBeenCalled();
  });

  it('ignores requests to other hosts', async () => {
    await run(new HttpRequest('GET', 'https://example.com/x'), (() =>
      throwError(() => new HttpErrorResponse({ status: 0 }))) as HttpHandlerFn);
    expect(network.markApiUnreachable).not.toHaveBeenCalled();
  });
});
