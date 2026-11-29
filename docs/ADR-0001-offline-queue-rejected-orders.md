# ADR-0001: Offline order queue — rejected orders

Status: Accepted (2026-11-29) · Branch: `fix/order-queue-client-errors`

## Context
The offline order queue retried every failed sync except 401, including 4xx client errors such as 422 for stale modifiers. Retrying never succeeds, so the sale never reached the API and the cashier had no way to resolve it.

## Decision
1. **Classification.** These keep retrying with exponential backoff, and become `out-of-sync` after `MAX_RETRIES`: network errors (status 0), 408, 429 and 5xx. A 401 keeps its existing handling. Every other 4xx makes the order `rejected` immediately. It is a terminal status and stores `rejection: { httpStatus: number | null; code; params; rejectedAt }`, taken from `parseApiError`.
2. **Never re-sent.** Automatic sync (reconnect, resume, interval), `processQueue`, `retryAll` and `pendingCount` all skip `rejected` orders.
3. **Migration on load.** Legacy entries don't store an HTTP status. A legacy `out-of-sync` entry becomes `rejected` (with `httpStatus: null`) only when its `errorCode` is on an explicit allow-list of API codes that are always 4xx: MODIFIER_INACTIVE, MODIFIER_NOT_ATTACHED, MODIFIER_NOT_FOUND, PRODUCT_NOT_FOUND, PRODUCT_INACTIVE, POS_NOT_FOUND, CURRENCY_MISMATCH, TOTAL_MISMATCH and VALIDATION_ERROR. Ambiguous entries stay `out-of-sync`: UNKNOWN_ERROR, a text-only error, or no code.
4. **Cashier actions** on the order-queue page:
   - **Discard:** asks for confirmation, then calls `remove(id)`.
   - **Move to cart:** calls `OrderQueueService.moveRejectedOrderToCart`. It is blocked if the cart has items, a product decision: "Finish or clear the current cart first". It first awaits `OrderService.ready()`. It rebuilds the lines from the **current** catalog, with current names and prices. It drops the offending lines (`core/utils/offending-lines.ts`, shared with order-summary) and any line whose product or modifier no longer exists. If any catalog fetch fails, the result is `catalog-unavailable` and nothing changes; a failed fetch is never treated as "modifier gone". If no lines remain, the result is `nothing-to-move`. The queue entry is removed only after the cart has been filled.
5. No API changes.

## Consequences
- A rejected sale needs cashier action. It is never silently dropped or retried forever.
- Identifying the affected lines depends on the API sending `params.modifierId` or `params.productId`. In DEV, inactive and unattached modifiers currently come back as 422 `INVALID_OPERATION` with no params. The POS then shows a generic error, and Move to cart still drops stale lines through the catalog check. This was reported to the API owner.
