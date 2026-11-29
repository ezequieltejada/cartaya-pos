import { isOffendingLine } from './offending-lines';

/**
 * Pins the line identification that order-summary used inline in handleSubmitError
 * (modifier and product rejections keyed on the API error code and params).
 */
describe('isOffendingLine', () => {
  const withMod = { productId: 'prod-1', modifiers: [{ modifierId: 'mod-1' }, { modifierId: 'mod-2' }] };
  const noMods = { productId: 'prod-2', modifiers: [] };
  const undefinedMods = { productId: 'prod-3' };

  ['MODIFIER_NOT_FOUND', 'MODIFIER_INACTIVE', 'MODIFIER_NOT_ATTACHED'].forEach((code) => {
    describe(code, () => {
      it('matches a line carrying the offending modifier', () => {
        expect(isOffendingLine(code, { modifierId: 'mod-2' }, withMod)).toBe(true);
      });

      it('does not match lines without that modifier', () => {
        expect(isOffendingLine(code, { modifierId: 'mod-9' }, withMod)).toBe(false);
        expect(isOffendingLine(code, { modifierId: 'mod-2' }, noMods)).toBe(false);
        expect(isOffendingLine(code, { modifierId: 'mod-2' }, undefinedMods)).toBe(false);
      });

      it('matches nothing when params carry no modifierId', () => {
        expect(isOffendingLine(code, {}, withMod)).toBe(false);
      });
    });
  });

  ['PRODUCT_NOT_FOUND', 'PRODUCT_INACTIVE'].forEach((code) => {
    describe(code, () => {
      it('matches lines of the offending product only', () => {
        expect(isOffendingLine(code, { productId: 'prod-1' }, withMod)).toBe(true);
        expect(isOffendingLine(code, { productId: 'prod-1' }, noMods)).toBe(false);
      });

      it('matches nothing when params carry no productId', () => {
        expect(isOffendingLine(code, {}, withMod)).toBe(false);
      });
    });
  });

  ['POS_NOT_FOUND', 'CURRENCY_MISMATCH', 'TOTAL_MISMATCH', 'VALIDATION_ERROR', 'UNKNOWN_ERROR'].forEach((code) => {
    it(`never matches a line for ${code}`, () => {
      expect(isOffendingLine(code, { modifierId: 'mod-1', productId: 'prod-1' }, withMod)).toBe(false);
    });
  });
});
