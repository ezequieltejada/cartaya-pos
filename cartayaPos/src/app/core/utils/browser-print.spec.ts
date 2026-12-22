import { browserPrintReceipt } from './browser-print';

describe('browserPrintReceipt', () => {
  it('puts the receipt text in a print root, calls window.print and cleans up', () => {
    let seen = '';
    const printSpy = jest.spyOn(window, 'print').mockImplementation(() => {
      seen = document.getElementById('receipt-print-root')?.textContent ?? '';
    });

    browserPrintReceipt('Burger\n - Sin cebolla\nPayment: Cash');

    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(seen).toBe('Burger\n - Sin cebolla\nPayment: Cash');
    expect(document.getElementById('receipt-print-root')).toBeNull();
    expect(document.getElementById('receipt-print-style')?.textContent).toContain('@media print');
    printSpy.mockRestore();
  });

  it('removes the print root even when printing throws', () => {
    const printSpy = jest.spyOn(window, 'print').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => browserPrintReceipt('x')).toThrow('blocked');
    expect(document.getElementById('receipt-print-root')).toBeNull();
    printSpy.mockRestore();
  });
});
