import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { Tenant } from '../../../core/models/tenant.model';
import { AuthService } from '../../../core/services/auth.service';
import { BusinessContextService } from '../../../core/services/business-context.service';
import { TenantService } from '../../../core/services/tenant.service';
import { LoginPage } from './login.page';
import { randomPassword } from '../../../../testing/random-password';
import { createSpyObj, SpyObj } from '../../../../testing/spy-obj';

describe('LoginPage', () => {
  let component: LoginPage;
  let router: { navigate: jest.Mock };
  let authService: SpyObj<AuthService>;
  let businessContext: SpyObj<BusinessContextService>;
  let tenantService: SpyObj<TenantService>;
  let callOrder: string[];

  const tenant: Tenant = { id: 't-1', name: 'Cafe Central', slug: 'cafe-central', role: 'Owner' };
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    router = {
      navigate: jest.fn().mockResolvedValue(true),
    };

    authService = createSpyObj('AuthService', ['login'], {
      isLoading: () => false,
    });
    authService.login.mockReturnValue(of({ id: 'user-1' } as any));

    callOrder = [];
    router.navigate.mockImplementation(async () => {
      callOrder.push('navigate');
      return true;
    });
    businessContext = createSpyObj('BusinessContextService', ['refresh']);
    businessContext.refresh.mockImplementation(async () => {
      callOrder.push('refresh');
      return 'ok';
    });
    tenantService = createSpyObj('TenantService', ['getSelectedTenant']);
    tenantService.getSelectedTenant.mockReturnValue(tenant);

    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: router },
        { provide: AuthService, useValue: authService },
        { provide: BusinessContextService, useValue: businessContext },
        { provide: TenantService, useValue: tenantService },
        {
          provide: ToastController,
          useValue: createSpyObj('ToastController', ['create']),
        },
        {
          provide: TranslateService,
          useValue: createSpyObj('TranslateService', ['instant']),
        },
      ],
    });

    component = TestBed.runInInjectionContext(() => new LoginPage());
    component.ngOnInit();
  });

  describe('after a successful login', () => {
    beforeEach(() => {
      component.loginForm.setValue({
        email: 'cashier@example.com',
        password: randomPassword(),
      });
    });

    it('refreshes the businesses before navigating', async () => {
      await component.onLogin();
      await settle();

      expect(businessContext.refresh).toHaveBeenCalledTimes(1);
      expect(callOrder).toEqual(['refresh', 'navigate']);
    });

    it('navigates to pos selection with replaceUrl when a business is selected', async () => {
      await component.onLogin();
      await settle();

      expect(router.navigate).toHaveBeenCalledWith(['/pos-selection'], {
        replaceUrl: true,
      });
    });

    it('navigates to business selection with replaceUrl when no business is selected', async () => {
      tenantService.getSelectedTenant.mockReturnValue(null);

      await component.onLogin();
      await settle();

      expect(router.navigate).toHaveBeenCalledWith(['/business-selection'], {
        replaceUrl: true,
      });
      expect(router.navigate).not.toHaveBeenCalledWith(['/pos-selection'], expect.anything());
    });

    it('does not refresh the businesses when the login fails', async () => {
      authService.login.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 401, error: { code: 'INVALID_CREDENTIALS' } }))
      );

      await component.onLogin();
      await settle();

      expect(businessContext.refresh).not.toHaveBeenCalled();
    });
  });

  describe('login errors', () => {
    it('maps the 403 INVALID_ORIGIN authCode to API_ERRORS.INVALID_ORIGIN', () => {
      const error = new HttpErrorResponse({
        status: 403,
        error: { statusCode: 403, code: 'MISSING_PERMISSIONS', authCode: 'INVALID_ORIGIN', message: 'Invalid origin' },
      });
      expect(LoginPage.errorKeyFor(error, true)).toBe('API_ERRORS.INVALID_ORIGIN');
    });

    it('maps the INVALID_CREDENTIALS code to its API_ERRORS key', () => {
      const error = new HttpErrorResponse({ status: 401, error: { code: 'INVALID_CREDENTIALS', message: 'English' } });
      expect(LoginPage.errorKeyFor(error, true)).toBe('API_ERRORS.INVALID_CREDENTIALS');
    });

    it('maps network failure / CORS rejection (status 0) to server unreachable', () => {
      expect(LoginPage.errorKeyFor(new HttpErrorResponse({ status: 0 }), true)).toBe(
        'AUTH.ERRORS.SERVER_UNREACHABLE'
      );
    });

    it('maps being offline to server unreachable', () => {
      expect(LoginPage.errorKeyFor(new Error('x'), false)).toBe('AUTH.ERRORS.SERVER_UNREACHABLE');
    });

    it('maps errors without a known code to UNKNOWN_ERROR', () => {
      expect(LoginPage.errorKeyFor(new HttpErrorResponse({ status: 500 }), true)).toBe(
        'API_ERRORS.UNKNOWN_ERROR'
      );
    });

    it('shows the error inline and keeps the form on a wrong password', async () => {
      authService.login.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 401, error: { code: 'INVALID_CREDENTIALS' } }))
      );
      component.loginForm.setValue({ email: 'a@b.com', password: randomPassword() });

      await component.onLogin();

      expect(component.errorKey()).toBe('API_ERRORS.INVALID_CREDENTIALS');
      expect(router.navigate).not.toHaveBeenCalled();
    });
  });

  describe('form reset', () => {
    it('clears email and password when the page is shown again (e.g. after logout)', () => {
      component.loginForm.setValue({ email: 'owner@example.com', password: randomPassword() });

      component.ionViewWillEnter();

      expect(component.loginForm.value).toEqual({ email: '', password: '' });
    });

    it('clears the form after a successful login', async () => {
      component.loginForm.setValue({ email: 'cashier@example.com', password: randomPassword() });

      await component.onLogin();

      expect(component.loginForm.value).toEqual({ email: '', password: '' });
    });
  });
});
