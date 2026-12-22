// Idempotency check against the DEV api: creates a throwaway owner, tenant, pos and product,
// sends one order twice with the same Idempotency-Key and confirms a single order exists.
// Runs in Node (>=18) or, pasted as an expression, in the pos page in Orca's browser (tests CORS too).
(async () => {
  const API = 'https://cartaya-api-dev.tailbc95f3.ts.net/api';
  const log = [];
  const check = (name, ok, extra) => log.push({ name, ok: !!ok, ...(extra ? { extra } : {}) });
  let token = null;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, replayed: res.headers.get('Idempotent-Replayed') };
  };
  const stamp = Date.now();
  const email = `e2e-${stamp}@example.com`;
  const pass = `Pw-${stamp}-xYz!`;
  let r = await call('POST', '/auth/sign-up/email', { email, password: pass, name: 'E2E Idempotency' });
  token = r.json?.token ?? null;
  if (!token) {
    r = await call('POST', '/auth/sign-in/email', { email, password: pass });
    token = r.json?.token ?? null;
  }
  check('signed in', token, r.status);
  const tenant = (await call('POST', '/tenants', { name: `E2E Idem ${stamp}`, settings: { currency: 'EUR' } })).json;
  const tenantId = tenant?.id ?? tenant?.tenant?.id;
  const posId = (await call('POST', `/tenants/${tenantId}/pos`, { name: `Caja ${stamp}` })).json?.id;
  const product = (await call('POST', `/tenants/${tenantId}/products`, { name: 'Cafe' })).json;
  const productId = product?.id;
  await call('POST', `/tenants/${tenantId}/products/${productId}/prices`, { amount: 2.5, currency: 'EUR' });
  check('fixtures', tenantId && posId && productId, { tenantId, posId, productId });

  const url = `/tenants/${tenantId}/pos/${posId}/orders`;
  const body = { items: [{ productId, quantity: 2, modifiers: [] }], totalAmount: 5, currency: 'EUR', orderType: 'take_away' };
  const key = (globalThis.crypto?.randomUUID ?? (() => `k-${stamp}`)).call(globalThis.crypto);
  const first = await call('POST', url, body, { 'Idempotency-Key': key });
  const second = await call('POST', url, body, { 'Idempotency-Key': key });
  check('first send creates the order (201)', first.status === 201, first.status);
  // In a browser the header is only readable if the api lists it in Access-Control-Expose-Headers; the pos does not read it
  const inBrowser = typeof window !== 'undefined';
  check('resend with the same key is 200 (+ Idempotent-Replayed where readable)', second.status === 200 && (second.replayed === 'true' || inBrowser), [second.status, second.replayed]);
  check('resend returns the same order', first.json?.orderId && first.json.orderId === second.json?.orderId);
  const other = await call('POST', url, { ...body, items: [{ productId, quantity: 1, modifiers: [] }], totalAmount: 2.5 }, { 'Idempotency-Key': key });
  check('same key, different body is 409 IDEMPOTENCY_KEY_REUSED', other.status === 409 && other.json?.code === 'IDEMPOTENCY_KEY_REUSED', [other.status, other.json?.code]);
  const list = await call('GET', url);
  const orders = list.json?.data ?? list.json?.orders ?? list.json;
  check('only one order exists', Array.isArray(orders) && orders.length === 1, Array.isArray(orders) ? orders.length : list.status);
  return { passed: log.every((l) => l.ok), log };
})().then((r) => { if (typeof process !== 'undefined' && process.stdout) console.log(JSON.stringify(r, null, 1)); return r; });
