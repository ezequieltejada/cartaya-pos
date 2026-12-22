const PRINT_ROOT_ID = 'receipt-print-root';
const PRINT_STYLE_ID = 'receipt-print-style';

/**
 * Print stylesheet: while printing, only the receipt is visible. The same text as the
 * Bluetooth receipt is shown in a monospace block sized like a thermal ticket.
 */
const PRINT_CSS = `
#${PRINT_ROOT_ID} { display: none; }
@media print {
  body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
  #${PRINT_ROOT_ID} {
    display: block !important;
    margin: 0;
    padding: 0;
    width: 80mm;
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    line-height: 1.3;
    white-space: pre-wrap;
    color: #000;
    background: #fff;
  }
  @page { margin: 4mm; }
}
`;

/** Prints the receipt text with the browser print dialog (window.print + print stylesheet). */
export function browserPrintReceipt(receiptContent: string, doc: Document = document): void {
  const win = doc.defaultView;
  if (!win || typeof win.print !== 'function') {
    throw new Error('Printing is not available on this platform');
  }

  if (!doc.getElementById(PRINT_STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = PRINT_STYLE_ID;
    style.textContent = PRINT_CSS;
    doc.head.appendChild(style);
  }

  doc.getElementById(PRINT_ROOT_ID)?.remove();
  const root = doc.createElement('pre');
  root.id = PRINT_ROOT_ID;
  root.textContent = receiptContent;
  doc.body.appendChild(root);

  try {
    win.print();
  } finally {
    root.remove();
  }
}
