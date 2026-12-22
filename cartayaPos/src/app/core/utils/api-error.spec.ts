import { HttpErrorResponse } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { API_ERROR_CODES, API_FIELD_ERROR_CODES, parseApiError, translateApiError, withStockProductName } from './api-error';
import en from '../../../assets/i18n/en.json';
import es from '../../../assets/i18n/es.json';
import ca from '../../../assets/i18n/ca.json';
import { createSpyObj } from '../../../testing/spy-obj';

describe('api-error', () => {
  describe('withStockProductName', () => {
    const items = [{ productId: 'p1', productName: 'Coffee' }];
    it('adds the product name for INSUFFICIENT_STOCK', () => {
      expect(withStockProductName('INSUFFICIENT_STOCK', { productId: 'p1', available: 1, requested: 3 }, items))
        .toEqual({ productId: 'p1', available: 1, requested: 3, productName: 'Coffee' });
    });
    it('falls back to the product id when the line is unknown', () => {
      expect(withStockProductName('INSUFFICIENT_STOCK', { productId: 'x' }, items)['productName']).toBe('x');
    });
    it('leaves other codes untouched', () => {
      const params = { a: 1 };
      expect(withStockProductName('TOTAL_MISMATCH', params, items)).toBe(params);
    });
  });

  const err = (status: number, error: unknown) => new HttpErrorResponse({ status, error });

  it('reads code, params and details', () => {
    const parsed = parseApiError(
      err(422, { statusCode: 422, code: 'VALIDATION_ERROR', message: 'English', details: [{ field: 'name', code: 'REQUIRED' }] })
    );
    expect(parsed.code).toBe('VALIDATION_ERROR');
    expect(parsed.details).toEqual([{ field: 'name', code: 'REQUIRED' }]);
  });

  it('parses a JSON string body (native HTTP)', () => {
    expect(parseApiError(err(403, '{"code":"MISSING_PERMISSIONS"}')).code).toBe('MISSING_PERMISSIONS');
  });

  it('maps a 403 with authCode INVALID_ORIGIN to INVALID_ORIGIN, not MISSING_PERMISSIONS', () => {
    const body = { statusCode: 403, code: 'MISSING_PERMISSIONS', authCode: 'INVALID_ORIGIN', message: 'Invalid origin' };
    expect(parseApiError(err(403, body)).code).toBe('INVALID_ORIGIN');
    expect(parseApiError(err(403, { code: 'MISSING_PERMISSIONS' })).code).toBe('MISSING_PERMISSIONS');
  });

  it('falls back to UNKNOWN_ERROR for missing or unlisted codes', () => {
    expect(parseApiError(err(500, null)).code).toBe('UNKNOWN_ERROR');
    expect(parseApiError(err(403, { code: 'FORBIDDEN' })).code).toBe('UNKNOWN_ERROR');
    expect(parseApiError(new Error('x')).code).toBe('UNKNOWN_ERROR');
  });

  it('translates by code with params and never uses message', () => {
    const translate = createSpyObj<TranslateService>('TranslateService', ['instant']);
    translate.instant.mockReturnValue('ok');
    translateApiError(translate, err(422, { code: 'CURRENCY_MISMATCH', message: 'English', params: { expected: 'EUR' } }));
    expect(translate.instant).toHaveBeenCalledWith('API_ERRORS.CURRENCY_MISMATCH', { expected: 'EUR' });
  });

  it('recognises the payment and status transition codes', () => {
    expect(parseApiError(err(400, { code: 'PAYMENT_INSUFFICIENT' })).code).toBe('PAYMENT_INSUFFICIENT');
    expect(parseApiError(err(409, { code: 'INVALID_STATUS_TRANSITION' })).code).toBe('INVALID_STATUS_TRANSITION');
  });

  [['en', en], ['es', es], ['ca', ca]].forEach(([lang, file]) => {
    it(`has distinct ${lang} messages for PAYMENT_INSUFFICIENT and INVALID_STATUS_TRANSITION`, () => {
      const messages = (file as { API_ERRORS: Record<string, string> }).API_ERRORS;
      expect(messages['PAYMENT_INSUFFICIENT']).toBeTruthy();
      expect(messages['INVALID_STATUS_TRANSITION']).toBeTruthy();
      expect(messages['PAYMENT_INSUFFICIENT']).not.toBe(messages['INVALID_STATUS_TRANSITION']);
    });

    it(`has the order lifecycle labels in ${lang}.json`, () => {
      const json = file as {
        ORDER_HISTORY: { STATUS: Record<string, string> };
        ORDER_DETAIL: { ACTIONS: Record<string, string> };
      };
      ['RECEIVED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'].forEach((s) =>
        expect(json.ORDER_HISTORY.STATUS[s]).toBeTruthy()
      );
      ['PREPARING', 'READY', 'COMPLETED', 'CANCEL'].forEach((a) =>
        expect(json.ORDER_DETAIL.ACTIONS[a]).toBeTruthy()
      );
    });

    it(`has every API code in ${lang}.json`, () => {
      const json = file as { API_ERRORS: Record<string, string>; API_FIELD_ERRORS: Record<string, string> };
      API_ERROR_CODES.forEach((c) => expect(json.API_ERRORS[c]).toBeTruthy());
      API_FIELD_ERROR_CODES.forEach((c) => expect(json.API_FIELD_ERRORS[c]).toBeTruthy());
    });
  });
});
