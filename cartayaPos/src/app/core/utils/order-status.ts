import type { OrderStatus } from '../../models/order.model';

/** Every status, in lifecycle order (cancelled last). */
export const ORDER_STATUSES: readonly OrderStatus[] = [
  'received', 'preparing', 'ready', 'completed', 'cancelled',
];

/** Max length of a cancel reason (API contract). */
export const CANCEL_REASON_MAX_LENGTH = 140;

/** Badge variant for an order status (design system: Nuevo = volt, Listo = success). */
export function orderStatusClass(status?: string): 'new' | 'success' | 'neutral' | 'warning' | 'danger' {
  switch (status) {
    case 'received':
      return 'new';
    case 'preparing':
      return 'warning';
    case 'ready':
    case 'completed':
      return 'success';
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

/** i18n key for an order status; unknown statuses fall back to the neutral label. */
export function orderStatusLabelKey(status: string): string {
  return (ORDER_STATUSES as readonly string[]).includes(status)
    ? `ORDER_HISTORY.STATUS.${status.toUpperCase()}`
    : 'ORDER_HISTORY.STATUS.UNKNOWN';
}

/** The only forward step allowed from a status; null when there is none. */
export function nextOrderStatus(status?: string): 'preparing' | 'ready' | 'completed' | null {
  switch (status) {
    case 'received':
      return 'preparing';
    case 'preparing':
      return 'ready';
    case 'ready':
      return 'completed';
    default:
      return null;
  }
}

/** i18n key of the button that moves an order to the given status. */
export function nextStatusActionKey(next: 'preparing' | 'ready' | 'completed'): string {
  return `ORDER_DETAIL.ACTIONS.${next.toUpperCase()}`;
}

/** Orders can only be cancelled while they are received or preparing. */
export function canCancelOrder(status?: string): boolean {
  return status === 'received' || status === 'preparing';
}

/** A cancel reason is required: non-blank and at most 140 characters. */
export function isValidCancelReason(reason: string | null | undefined): boolean {
  const trimmed = (reason ?? '').trim();
  return trimmed.length > 0 && trimmed.length <= CANCEL_REASON_MAX_LENGTH;
}
