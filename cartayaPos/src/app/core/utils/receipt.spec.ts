import {
  receiptExtrasFor,
  receiptItemNoteLines,
  receiptOrderInfoLines,
  receiptPaymentLines,
} from './receipt';

const fmt = (amount: number) => `$${amount.toFixed(2)}`;

describe('receipt utils', () => {
  describe('receiptPaymentLines', () => {
    it('prints method, tendered and change for cash', () => {
      const lines = receiptPaymentLines(
        { method: 'cash', amountTenderedCents: 2000, changeCents: 350 },
        fmt
      );
      expect(lines).toEqual(['Payment: Cash', 'Tendered: $20.00', 'Change: $3.50']);
    });

    it('prints only the method for card', () => {
      expect(
        receiptPaymentLines({ method: 'card', amountTenderedCents: null, changeCents: null }, fmt)
      ).toEqual(['Payment: Card']);
    });

    it('prints nothing for orders without payment info', () => {
      expect(receiptPaymentLines(null, fmt)).toEqual([]);
      expect(receiptPaymentLines({ method: null, amountTenderedCents: null, changeCents: null }, fmt)).toEqual([]);
    });
  });

  describe('receiptOrderInfoLines', () => {
    it('prints type, table and customer for dine in', () => {
      expect(
        receiptOrderInfoLines({ orderType: 'dine_in', tableLabel: ' 12 ', customerName: 'Ana' })
      ).toEqual(['Type: Dine in', 'Table: 12', 'Customer: Ana']);
    });

    it('omits the table for take away and blank customers', () => {
      expect(
        receiptOrderInfoLines({ orderType: 'take_away', tableLabel: '12', customerName: ' ' })
      ).toEqual(['Type: Take away']);
    });

    it('prints nothing for old orders without those fields', () => {
      expect(receiptOrderInfoLines({})).toEqual([]);
    });
  });

  describe('receiptItemNoteLines', () => {
    it('prints the note when present', () => {
      expect(receiptItemNoteLines('no onions')).toEqual(['  Note: no onions']);
    });

    it('prints nothing for blank or missing notes', () => {
      expect(receiptItemNoteLines('  ')).toEqual([]);
      expect(receiptItemNoteLines(null)).toEqual([]);
      expect(receiptItemNoteLines(undefined)).toEqual([]);
    });
  });

  describe('receiptExtrasFor', () => {
    const details = { orderType: 'dine_in' as const, tableLabel: '7', customerName: 'Bo' };

    it('computes the change for a cash payment', () => {
      const extras = receiptExtrasFor({ method: 'cash', amountTenderedCents: 2000 }, details, 1650);
      expect(extras.payment).toEqual({ method: 'cash', amountTenderedCents: 2000, changeCents: 350 });
      expect(extras.tableLabel).toBe('7');
    });

    it('has no amounts for card and drops the table for take away', () => {
      const extras = receiptExtrasFor({ method: 'card' }, { ...details, orderType: 'take_away' }, 1650);
      expect(extras.payment).toEqual({ method: 'card', amountTenderedCents: null, changeCents: null });
      expect(extras.tableLabel).toBeNull();
    });
  });
});
