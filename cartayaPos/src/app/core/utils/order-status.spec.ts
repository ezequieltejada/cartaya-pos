import {
  canCancelOrder,
  isValidCancelReason,
  nextOrderStatus,
  nextStatusActionKey,
  orderStatusClass,
  orderStatusLabelKey,
} from './order-status';

describe('order-status utils', () => {
  describe('nextOrderStatus (the only forward button)', () => {
    it('follows received -> preparing -> ready -> completed', () => {
      expect(nextOrderStatus('received')).toBe('preparing');
      expect(nextOrderStatus('preparing')).toBe('ready');
      expect(nextOrderStatus('ready')).toBe('completed');
    });

    it('offers no forward step once completed or cancelled', () => {
      expect(nextOrderStatus('completed')).toBeNull();
      expect(nextOrderStatus('cancelled')).toBeNull();
      expect(nextOrderStatus(undefined)).toBeNull();
      expect(nextOrderStatus('unknown')).toBeNull();
    });

    it('maps each step to its button label key', () => {
      expect(nextStatusActionKey('preparing')).toBe('ORDER_DETAIL.ACTIONS.PREPARING');
      expect(nextStatusActionKey('ready')).toBe('ORDER_DETAIL.ACTIONS.READY');
      expect(nextStatusActionKey('completed')).toBe('ORDER_DETAIL.ACTIONS.COMPLETED');
    });
  });

  describe('canCancelOrder', () => {
    it('is allowed only from received and preparing', () => {
      expect(canCancelOrder('received')).toBe(true);
      expect(canCancelOrder('preparing')).toBe(true);
      expect(canCancelOrder('ready')).toBe(false);
      expect(canCancelOrder('completed')).toBe(false);
      expect(canCancelOrder('cancelled')).toBe(false);
      expect(canCancelOrder(undefined)).toBe(false);
    });
  });

  describe('isValidCancelReason', () => {
    it('requires a non-blank reason', () => {
      expect(isValidCancelReason('')).toBe(false);
      expect(isValidCancelReason('   ')).toBe(false);
      expect(isValidCancelReason(undefined)).toBe(false);
      expect(isValidCancelReason('Customer left')).toBe(true);
    });

    it('allows at most 140 characters', () => {
      expect(isValidCancelReason('a'.repeat(140))).toBe(true);
      expect(isValidCancelReason('a'.repeat(141))).toBe(false);
    });
  });

  describe('badge and label', () => {
    it('has a label key for every status and falls back for unknown ones', () => {
      expect(orderStatusLabelKey('preparing')).toBe('ORDER_HISTORY.STATUS.PREPARING');
      expect(orderStatusLabelKey('cancelled')).toBe('ORDER_HISTORY.STATUS.CANCELLED');
      expect(orderStatusLabelKey('nope')).toBe('ORDER_HISTORY.STATUS.UNKNOWN');
    });

    it('picks a badge variant per status', () => {
      expect(orderStatusClass('received')).toBe('new');
      expect(orderStatusClass('preparing')).toBe('warning');
      expect(orderStatusClass('ready')).toBe('success');
      expect(orderStatusClass('completed')).toBe('success');
      expect(orderStatusClass('cancelled')).toBe('danger');
      expect(orderStatusClass('x')).toBe('neutral');
    });
  });
});
