import type { OrderDetails, OrderPayment, OrderType, PaymentInput } from '../../models/order.model';
import { changeCents } from './payment';

/** Order-level data printed on a receipt. All fields are optional (old orders have none). */
export interface ReceiptExtras {
  orderType?: OrderType | null;
  tableLabel?: string | null;
  customerName?: string | null;
  payment?: OrderPayment | null;
}

type MoneyFormat = (amount: number) => string;

/** Receipt data for an order just submitted from the cart (the API echoes the same values). */
export function receiptExtrasFor(
  payment: PaymentInput | undefined,
  details: OrderDetails,
  totalCents: number
): ReceiptExtras {
  let orderPayment: OrderPayment | null = null;
  if (payment?.method === 'card') {
    orderPayment = { method: 'card', amountTenderedCents: null, changeCents: null };
  } else if (payment?.method === 'cash') {
    orderPayment = {
      method: 'cash',
      amountTenderedCents: payment.amountTenderedCents,
      changeCents: changeCents(totalCents, payment.amountTenderedCents),
    };
  }
  return {
    orderType: details.orderType,
    tableLabel: details.orderType === 'dine_in' ? details.tableLabel : null,
    customerName: details.customerName,
    payment: orderPayment,
  };
}

/** Order type, table and customer lines. */
export function receiptOrderInfoLines(extras: ReceiptExtras): string[] {
  const lines: string[] = [];
  if (extras.orderType) {
    lines.push(`Type: ${extras.orderType === 'dine_in' ? 'Dine in' : 'Take away'}`);
  }
  if (extras.orderType === 'dine_in' && extras.tableLabel?.trim()) {
    lines.push(`Table: ${extras.tableLabel.trim()}`);
  }
  if (extras.customerName?.trim()) {
    lines.push(`Customer: ${extras.customerName.trim()}`);
  }
  return lines;
}

/** The kitchen note of an item (empty when it has none). */
export function receiptItemNoteLines(note: string | null | undefined): string[] {
  const text = note?.trim();
  return text ? [`  Note: ${text}`] : [];
}

/** Payment method and, for cash, tendered amount and change. */
export function receiptPaymentLines(
  payment: OrderPayment | null | undefined,
  format: MoneyFormat
): string[] {
  if (!payment?.method) return [];
  if (payment.method === 'card') return ['Payment: Card'];

  const lines = ['Payment: Cash'];
  if (payment.amountTenderedCents !== null && payment.amountTenderedCents !== undefined) {
    lines.push(`Tendered: ${format(payment.amountTenderedCents / 100)}`);
    lines.push(`Change: ${format((payment.changeCents ?? 0) / 100)}`);
  }
  return lines;
}
