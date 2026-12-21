/** Total of an order in cents (the app keeps totals as decimals). */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/** Change to give back, in cents; never negative. */
export function changeCents(totalCents: number, tenderedCents: number): number {
  return Math.max(0, tenderedCents - totalCents);
}

/** Cash can be confirmed only when the tendered amount covers the total. */
export function isTenderSufficient(totalCents: number, tenderedCents: number | null): boolean {
  return tenderedCents !== null && Number.isFinite(tenderedCents) && tenderedCents >= totalCents;
}

/**
 * Parses what the cashier typed ("12", "12.5", "12,50") into cents.
 * Returns null for empty, negative or unparseable input.
 */
export function parseTenderedCents(input: string | null | undefined): number | null {
  const text = (input ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(text)) return null;
  return Math.round(parseFloat(text) * 100);
}

/** Banknote steps used to build the "next round amount" quick buttons. */
const ROUND_STEPS_CENTS = [500, 1000, 2000, 5000, 10000];

/**
 * Quick amounts for the cash input: the exact total first, then the next
 * round amounts above it (distinct, ascending, at most `max` in total).
 */
export function quickTenderAmountsCents(totalCents: number, max = 4): number[] {
  const amounts = [totalCents];
  for (const step of ROUND_STEPS_CENTS) {
    const rounded = Math.ceil(totalCents / step) * step;
    if (rounded > totalCents && !amounts.includes(rounded)) {
      amounts.push(rounded);
    }
  }
  return amounts.slice(0, max);
}
