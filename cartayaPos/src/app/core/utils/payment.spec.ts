import {
  changeCents,
  isTenderSufficient,
  parseTenderedCents,
  quickTenderAmountsCents,
  toCents,
} from './payment';

describe('payment utils', () => {
  describe('toCents', () => {
    it('converts a decimal total to cents without float drift', () => {
      expect(toCents(16.5)).toBe(1650);
      expect(toCents(0.1 + 0.2)).toBe(30);
      expect(toCents(19.99)).toBe(1999);
    });
  });

  describe('changeCents', () => {
    it('is tendered minus total', () => {
      expect(changeCents(1650, 2000)).toBe(350);
    });

    it('is 0 for an exact payment', () => {
      expect(changeCents(1650, 1650)).toBe(0);
    });

    it('never goes negative when tendered < total', () => {
      expect(changeCents(1650, 1000)).toBe(0);
    });
  });

  describe('isTenderSufficient', () => {
    it('is false when tendered < total', () => {
      expect(isTenderSufficient(1650, 1649)).toBe(false);
    });

    it('is true for the exact total and above', () => {
      expect(isTenderSufficient(1650, 1650)).toBe(true);
      expect(isTenderSufficient(1650, 5000)).toBe(true);
    });

    it('is false when nothing (or garbage) was entered', () => {
      expect(isTenderSufficient(1650, null)).toBe(false);
      expect(isTenderSufficient(1650, NaN)).toBe(false);
    });
  });

  describe('parseTenderedCents', () => {
    it('parses integers, decimals and comma decimals', () => {
      expect(parseTenderedCents('20')).toBe(2000);
      expect(parseTenderedCents('12.5')).toBe(1250);
      expect(parseTenderedCents('12,50')).toBe(1250);
      expect(parseTenderedCents(' 7.05 ')).toBe(705);
    });

    it('returns null for empty, negative or invalid input', () => {
      expect(parseTenderedCents('')).toBeNull();
      expect(parseTenderedCents(null)).toBeNull();
      expect(parseTenderedCents('-5')).toBeNull();
      expect(parseTenderedCents('abc')).toBeNull();
      expect(parseTenderedCents('1.234')).toBeNull();
    });
  });

  describe('quickTenderAmountsCents', () => {
    it('starts with the exact total, then ascending round amounts', () => {
      expect(quickTenderAmountsCents(1650)).toEqual([1650, 2000, 5000, 10000]);
    });

    it('does not repeat the total when it is already a round amount', () => {
      expect(quickTenderAmountsCents(2000)).toEqual([2000, 5000, 10000]);
      expect(quickTenderAmountsCents(320)).toEqual([320, 500, 1000, 2000]);
    });

    it('caps the number of buttons', () => {
      expect(quickTenderAmountsCents(1650, 2)).toEqual([1650, 2000]);
    });
  });
});
