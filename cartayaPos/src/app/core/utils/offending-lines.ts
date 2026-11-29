/** Minimal line shape shared by cart lines and queued order payload lines. */
export interface LineRef {
  productId: string;
  modifiers?: Array<{ modifierId: string }>;
}

/**
 * Whether an order line is the one an API rejection points at.
 * Modifier codes match on params.modifierId, product codes on params.productId;
 * every other code never identifies a line.
 */
export function isOffendingLine(
  code: string,
  params: Record<string, unknown>,
  item: LineRef
): boolean {
  switch (code) {
    case 'PRODUCT_NOT_FOUND':
    case 'PRODUCT_INACTIVE':
      return item.productId === params['productId'];
    case 'MODIFIER_NOT_FOUND':
    case 'MODIFIER_INACTIVE':
    case 'MODIFIER_NOT_ATTACHED':
      return (item.modifiers ?? []).some((m) => m.modifierId === params['modifierId']);
    default:
      return false;
  }
}
