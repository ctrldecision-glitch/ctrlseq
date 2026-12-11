interface Result<T = unknown> {
  results: T[];
  meta?: { changes?: number; served_by_region?: string; served_by_primary?: boolean; timings?: { sql_duration_ms?: number } };
}
interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<Result<T>>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Env {
  DB: { prepare(sql: string): Statement; batch<T>(statements: Statement[]): Promise<Result<T>[]> };
  PAYPAL_CLIENT_ID: string;
  PAYPAL_CLIENT_SECRET: string;
  PAYPAL_MERCHANT_ID: string;
  PAYPAL_WEBHOOK_ID: string;
  PAYPAL_RECONCILED_LEGACY_ORDER?: string;
}
interface Context { request: Request; env: Env; waitUntil?(work: Promise<unknown>): void; timings?: Timings }
type Timings = Record<string, { duration: number; count: number }>;
interface Order {
  id: string;
  intake_json: string;
  intake_email: string;
  payment_email: string | null;
  paid_at: number | null;
  amount: number;
  currency: string;
  total: number;
  outstanding_balance: number;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  payment_provider: 'razorpay' | 'paypal';
  paypal_environment: string | null;
  paypal_order_id: string | null;
  paypal_capture_id: string | null;
  paypal_merchant_id: string | null;
  paypal_approval_url: string | null;
  paypal_create_attempted_at: number;
  paypal_capture_attempted_at: number;
  status: string;
  formspree_status: string;
  formspree_paid_status: string;
}
type PayPalAPI = (path: string, init?: RequestInit, requestId?: string) => Promise<any>;
class HttpError extends Error {
  constructor(public status: number, message: string, public retryAfter?: number) { super(message); }
}
const encoder = new TextEncoder();
const fields = ['landing_page_url', 'ideal_buyer', 'conversion_action', 'cost_of_waiting', 'buyer_objections', 'restrictions', 'email'];
const amount = 12450;
const currency = 'USD';

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: {
    ...headers,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  } });
}
function failure(error: unknown, request: Request) {
  const status = error instanceof HttpError ? error.status : 503;
  if (status >= 500) {
    const path = new URL(request.url).pathname;
    const route = ['/api/payments/create', '/api/payments/status', '/api/payments/capture', '/api/payments/paypal/webhook'].includes(path)
      ? path : 'unknown';
    const ray = request.headers.get('cf-ray') || '';
    // Correlation only. Never log exception messages, provider responses, bodies,
    // queries, capabilities, intake answers or credentials.
    console.error(JSON.stringify({ event: 'payment_api_failure', status, route,
      ...(/^[a-f0-9]{16,32}(?:-[A-Z]{3})?$/.test(ray) ? { ray } : {}),
      kind: error instanceof HttpError ? 'service_error' : error instanceof SyntaxError ? 'invalid_json' : 'backend_error' }));
  }
  return json({ error: error instanceof HttpError ? error.message :
    'Your order could not be confirmed. Your answers are saved. Please retry shortly.' }, status,
    error instanceof HttpError && error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {});
}
async function measured<T>(timings: Timings | undefined, name: string, work: () => Promise<T>) {
  const start = performance.now();
  try { return await work(); }
  finally {
    if (timings) {
      const metric = timings[name] ||= { duration: 0, count: 0 };
      metric.duration += performance.now() - start;
      metric.count++;
    }
  }
}
function timedDatabase(db: Env['DB'], timings: Timings): Env['DB'] {
  const originals = new WeakMap<Statement, Statement>();
  function metadata(result: Result) {
    const meta = result.meta;
    if (meta?.timings?.sql_duration_ms !== undefined) {
      const metric = timings.d1_sql ||= {duration:0,count:0};
      metric.duration += meta.timings.sql_duration_ms; metric.count++;
    }
    if (meta?.served_by_region && /^[A-Za-z0-9-]{1,16}$/.test(meta.served_by_region)) {
      timings['d1_region_' + meta.served_by_region.toLowerCase()] = {duration:0,count:1};
    }
    if (meta?.served_by_primary === true) timings.d1_primary = {duration:0,count:1};
  }
  return {
    prepare(sql) {
      let inner = db.prepare(sql);
      const statement: Statement = {
        bind(...values) { inner=inner.bind(...values); originals.set(statement,inner); return statement; },
        async first<T>() { const r=await measured(timings,'d1',()=>inner.all<T>()); metadata(r); return r.results[0] || null; },
        async all<T>() { const r=await measured(timings,'d1',()=>inner.all<T>()); metadata(r); return r; },
        async run() { return measured(timings,'d1',()=>inner.run()); },
      };
      originals.set(statement,inner); return statement;
    },
    async batch<T>(statements) {
      const results=await measured(timings,'d1',()=>db.batch<T>(statements.map(s=>originals.get(s)||s)));
      for (const r of results) metadata(r);
      return results;
    },
  };
}
async function hash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
    byte => byte.toString(16).padStart(2, '0')).join('');
}
async function bodyText(request: Request, limit: number) {
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, 'Request too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Missing request.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, 'Request too large.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
function validateIntake(input: Record<string, unknown>) {
  const answers: Record<string, string> = {};
  for (const field of fields) {
    if (input[field] !== undefined && typeof input[field] !== 'string') throw new HttpError(400, 'Invalid intake answers.');
    answers[field] = ((input[field] as string) || '').trim();
    if (answers[field].length > (field === 'email' ? 254 : 5000)) throw new HttpError(400, 'An intake answer is too long.');
  }
  if (!answers.ideal_buyer || !answers.conversion_action ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.email)) throw new HttpError(400, 'Complete the required fields.');
  try {
    const url = new URL(answers.landing_page_url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
  } catch { throw new HttpError(400, 'Enter a valid page URL.'); }
  return answers;
}
// No live host, configurable endpoint, SDK, or client-side credentials.
const paypalBase = 'https://api-m.sandbox.paypal.com';
const providerId = /^[A-Z0-9]{10,32}$/;
const retryHorizon = 5 * 60 * 60 * 1000; // PayPal retains request IDs for six hours.
let oauthCache: { key: string; token: string; expiresAt: number } | undefined;
function paypal(env: Env, timings?: Timings): PayPalAPI {
  let token: Promise<string> | undefined;
  return async (path, init = {}, requestId) => {
    token ||= (async () => {
      const cacheKey = await hash(env.PAYPAL_CLIENT_ID + '\0' + env.PAYPAL_CLIENT_SECRET);
      if (oauthCache?.key === cacheKey && oauthCache.expiresAt > performance.now()) {
        if (timings) timings.paypal_auth_cached = { duration: 0, count: 1 };
        return oauthCache.token;
      }
      return measured(timings, 'paypal_auth', async () => {
        const response = await fetch(paypalBase + '/v1/oauth2/token', {
          method: 'POST', headers: { Authorization: 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_CLIENT_SECRET),
            'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=client_credentials', signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new HttpError(502, 'Sandbox payments are unavailable. Please retry.');
        const data = await response.json() as { access_token?: string; expires_in?: number };
        if (!data.access_token) throw new HttpError(502, 'Sandbox payments are unavailable. Please retry.');
        // Isolate memory only, credential-scoped, at most four minutes. A secret
        // change or a provider 401 invalidates reuse; no token reaches the browser.
        if (typeof data.expires_in === 'number' && data.expires_in > 60) {
          oauthCache = { key: cacheKey, token: data.access_token,
            expiresAt: performance.now() + Math.min(data.expires_in - 60, 240) * 1000 };
        }
        return data.access_token;
      });
    })();
    const accessToken = await token;
    const name = path.endsWith('/capture') ? 'paypal_capture' :
      path.endsWith('/v2/checkout/orders') ? 'paypal_create' :
      path.endsWith('/verify-webhook-signature') ? 'paypal_verify' : 'paypal_read';
    return measured(timings, name, async () => {
      const response = await fetch(paypalBase + path, {
        ...init, headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json',
          Prefer: 'return=representation', ...(requestId ? { 'PayPal-Request-Id': requestId } : {}) },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 401 && oauthCache?.token === accessToken) oauthCache = undefined;
      if (!response.ok) throw new HttpError(502, 'Payment service is unavailable. Your answers are saved. Please retry.');
      return response.json();
    });
  };
}
function previousOrderId(order: Order) {
  const match = /^CS-PP-([a-f0-9]{32})$/.exec(order.id);
  return match ? 'CS-' + match[1] : null;
}
async function paypalAccessHash(accessHash: string) {
  return hash('ctrlseq:paypal:sandbox:handoff:v1|' + accessHash);
}
async function findOrder(env: Env, accessHash: string) {
  // An authorized handoff has its own provider-scoped row. The legacy row and
  // capability hash remain intact. Lookup also recovers a lost create response.
  const scoped = await paypalAccessHash(accessHash);
  return env.DB.prepare(`SELECT * FROM orders WHERE access_hash IN (?, ?)
    ORDER BY CASE WHEN access_hash = ? THEN 0 ELSE 1 END LIMIT 1`)
    .bind(scoped, accessHash, scoped).first<Order>();
}
function legacyHasNoRecordedPayment(order: Order) {
  return /^CS-[a-f0-9]{32}$/.test(order.id) && order.payment_provider === 'razorpay' && order.status === 'ready' &&
    /^order_[A-Za-z0-9]+$/.test(order.razorpay_order_id || '') && order.razorpay_payment_id === null &&
    order.payment_email === null && order.paid_at === null && order.formspree_paid_status === 'pending' &&
    order.amount === amount && order.currency === currency && order.total === 24900 && order.outstanding_balance === 24900 &&
    order.paypal_order_id === null && order.paypal_capture_id === null && order.paypal_environment === null &&
    order.paypal_merchant_id === null && order.paypal_approval_url === null &&
    order.paypal_create_attempted_at === 0 && order.paypal_capture_attempted_at === 0;
}
function requireReconciledLegacy(order: Order, env: Env) {
  // This operator-reviewed Sandbox exception is never a browser-controlled reset.
  // A null D1 payment ID alone is not evidence that an old order is unpaid.
  if (env.PAYPAL_RECONCILED_LEGACY_ORDER !== order.id + ':' + order.razorpay_order_id || !legacyHasNoRecordedPayment(order)) {
    throw new HttpError(409, 'This order requires merchant review. Please contact CTRLSEQ before making another payment.');
  }
}
function requirePayPal(order: Order, env: Env) {
  if (order.payment_provider !== 'paypal' || order.paypal_environment !== 'sandbox' ||
      order.paypal_merchant_id !== env.PAYPAL_MERCHANT_ID) {
    throw new HttpError(409, 'This order requires merchant review. Please contact CTRLSEQ before making another payment.');
  }
}
function exactAmount(value: any) {
  return value?.currency_code === currency && value?.value === '124.50';
}
function checkProviderOrder(order: Order, remote: any, env: Env) {
  requirePayPal(order, env);
  const unit = remote.purchase_units?.[0];
  if (!providerId.test(remote.id || '') || remote.id !== order.paypal_order_id || remote.intent !== 'CAPTURE' ||
      !Array.isArray(remote.purchase_units) || remote.purchase_units.length !== 1 || unit.reference_id !== order.id || unit.custom_id !== order.id ||
      unit.invoice_id !== order.id || !exactAmount(unit.amount) || unit.payee?.merchant_id !== order.paypal_merchant_id) {
    throw new HttpError(409, 'Payment order could not be verified.');
  }
}
function approvalURL(remote: any) {
  const link = remote.links?.find((item: any) => ['payer-action', 'approve'].includes(item.rel) && item.method === 'GET');
  try {
    const url = new URL(link?.href);
    if (url.protocol === 'https:' && url.hostname === 'www.sandbox.paypal.com' && !url.port &&
        !url.username && !url.password && ['/checkoutnow', '/webapps/hermes'].includes(url.pathname) &&
        url.searchParams.get('token') === remote.id) return url.href;
  } catch { /* Untrusted or missing HATEOAS destination. */ }
  throw new HttpError(409, 'Checkout requires merchant review.');
}
async function markCaptured(env: Env, order: Order, remote: any, api: PayPalAPI) {
  checkProviderOrder(order, remote, env);
  const captures = remote.purchase_units[0].payments?.captures;
  if (remote.status !== 'COMPLETED' || captures?.length !== 1 || !providerId.test(captures[0].id || '')) {
    throw new HttpError(409, 'Payment capture is not confirmed. Please retry shortly.');
  }
  const embedded = captures[0];
  const capture = await api('/v2/payments/captures/' + encodeURIComponent(embedded.id));
  if (capture.id !== embedded.id || capture.status !== 'COMPLETED' || embedded.status !== 'COMPLETED' ||
      !exactAmount(capture.amount) || !exactAmount(embedded.amount) || capture.final_capture !== true ||
      embedded.final_capture !== true || capture.payee?.merchant_id !== order.paypal_merchant_id ||
      capture.supplementary_data?.related_ids?.order_id !== order.paypal_order_id ||
      (capture.invoice_id && capture.invoice_id !== order.id) || (capture.custom_id && capture.custom_id !== order.id)) {
    throw new HttpError(409, 'Payment capture could not be verified. Please contact CTRLSEQ.');
  }
  const payer = remote.payment_source?.paypal;
  await env.DB.prepare(`UPDATE orders SET status = 'paid', paypal_capture_id = ?, payment_email = ?,
    paypal_payer_id = ?, outstanding_balance = 12450, paid_at = COALESCE(paid_at, ?)
    WHERE id = ? AND payment_provider = 'paypal' AND paypal_order_id = ?
    AND (paypal_capture_id IS NULL OR paypal_capture_id = ?)`)
    .bind(capture.id, payer?.email_address || remote.payer?.email_address || null,
      payer?.account_id || remote.payer?.payer_id || null, Date.now(), order.id, order.paypal_order_id, capture.id).run();
  const saved = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(order.id).first<Order>();
  if (saved?.paypal_capture_id !== capture.id) throw new HttpError(409, 'Payment requires merchant review.');
}
async function claimProvider(env: Env, order: Order, kind: 'create' | 'capture') {
  const now = Date.now();
  const firstAttempt = order[kind === 'create' ? 'paypal_create_attempted_at' : 'paypal_capture_attempted_at'];
  if (firstAttempt && now - firstAttempt >= retryHorizon) {
    throw new HttpError(409, 'Payment requires merchant reconciliation. Please contact CTRLSEQ before making another payment.');
  }
  const token = crypto.randomUUID();
  const claimed = await env.DB.prepare(`UPDATE orders SET paypal_${kind}_lease_until = ?, paypal_${kind}_lease_token = ?,
    paypal_${kind}_attempted_at = CASE WHEN paypal_${kind}_attempted_at = 0 THEN ? ELSE paypal_${kind}_attempted_at END,
    status = CASE WHEN ? = 'create' THEN 'creating' ELSE status END
    WHERE id = ? AND status != 'paid' AND paypal_${kind}_lease_until < ?
    AND paypal_${kind}_attempted_at = ?
    AND (paypal_${kind}_attempted_at = 0 OR paypal_${kind}_attempted_at > ?) RETURNING *`)
    .bind(now + 120000, token, now, kind, order.id, now, firstAttempt, now - retryHorizon).first<Order>();
  if (!claimed) throw new HttpError(409, 'Your payment is being reconciled. Please retry shortly.');
  return async () => {
    await env.DB.prepare(`UPDATE orders SET paypal_${kind}_lease_until = 0, paypal_${kind}_lease_token = NULL
      WHERE id = ? AND paypal_${kind}_lease_token = ?`).bind(order.id, token).run();
  };
}
async function reconcile(env: Env, order: Order, api: PayPalAPI) {
  if (order.status === 'paid') return true; // Includes verified historical Razorpay rows.
  requirePayPal(order, env);
  const previousId = previousOrderId(order);
  if (previousId) {
    const legacy = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(previousId).first<Order>();
    if (!legacy || !legacyHasNoRecordedPayment(legacy)) {
      throw new HttpError(409, 'This order requires merchant review. Please contact CTRLSEQ before making another payment.');
    }
  }
  if (!order.paypal_order_id) return false;
  let remote = await api('/v2/checkout/orders/' + encodeURIComponent(order.paypal_order_id));
  checkProviderOrder(order, remote, env);
  if (remote.status === 'APPROVED' && !remote.purchase_units[0].payments?.captures?.length) {
    const release = await claimProvider(env, order, 'capture');
    try {
      // The same key and empty payload survive a lost reply. Never replace an uncertain order.
      try { await api('/v2/checkout/orders/' + encodeURIComponent(order.paypal_order_id) + '/capture',
        { method: 'POST', body: '{}' }, 'P-' + order.id); }
      catch { /* Independently read the canonical order after an ambiguous result. */ }
      remote = await api('/v2/checkout/orders/' + encodeURIComponent(order.paypal_order_id));
    } finally { await release(); }
  }
  if (remote.status !== 'COMPLETED') return false;
  await markCaptured(env, order, remote, api);
  return true;
}
function confirmation(order: Order) {
  return { orderId: order.id, status: 'paid', amount, currency, outstandingBalance: 12450 };
}

async function sendFormspree(order: Order, paid: boolean, timings?: Timings) {
    const response = await measured(timings, 'formspree', () => fetch('https://formspree.io/f/mljbqbjn', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...JSON.parse(order.intake_json), ctrlseq_order_id: order.id,
        notification_id: (paid ? 'paid:' : 'intake:') + order.id,
        payment_status: paid ? 'paid' : 'pending', amount_due: paid ? '0.00' : '124.50', currency, total: '249.00',
        amount_paid: paid ? '124.50' : '0.00', outstanding_balance: paid ? '124.50' : '249.00',
        payment_provider: order.payment_provider || 'razorpay',
        ...(previousOrderId(order) ? { previous_ctrlseq_order_id: previousOrderId(order) } : {}),
        paypal_order_id: order.paypal_order_id, paypal_capture_id: order.paypal_capture_id,
        paypal_merchant_id: order.paypal_merchant_id, paypal_environment: order.paypal_environment,
        razorpay_order_id: order.razorpay_order_id, razorpay_payment_id: order.razorpay_payment_id }),
      signal: AbortSignal.timeout(15000),
    }));
    if (!response.ok) throw new HttpError(502, 'Your answers are saved. Please retry to continue to payment.');
 }

// Claims and fenced acknowledgements coordinate webhooks, callbacks, and recovery.
// Formspree delivery still has an unavoidable send/ack crash window.
async function notifyFormspree(env: Pick<Env, 'DB'>, order: Order, paid = false, timings?: Timings) {
  const statusColumn = paid ? 'formspree_paid_status' : 'formspree_status';
  const leaseColumn = paid ? 'formspree_paid_lease_until' : 'formspree_lease_until';
  const tokenColumn = paid ? 'formspree_paid_lease_token' : 'formspree_lease_token';
  if (order[statusColumn] === 'sent') return;
  const now = Date.now();
  const leaseToken = crypto.randomUUID();
  const claimed = await env.DB.prepare(`UPDATE orders SET ${leaseColumn} = ?, ${tokenColumn} = ?,
    formspree_paid_attempted_at = CASE WHEN ? = 1 THEN ? ELSE formspree_paid_attempted_at END
    WHERE id = ? AND ${statusColumn} != 'sent' AND ${leaseColumn} < ?
    AND (? = 0 OR status = 'paid') RETURNING *`)
    .bind(now + 120000, leaseToken, paid ? 1 : 0, now, order.id, now, paid ? 1 : 0).first<Order>();
  if (!claimed) {
    if (paid) return;
    throw new HttpError(409, 'Your order is being prepared. Please retry shortly.');
  }
  try {
    await sendFormspree(claimed, paid, timings);
    await env.DB.prepare(`UPDATE orders SET ${statusColumn} = 'sent'
      WHERE id = ? AND ${tokenColumn} = ?`).bind(order.id, leaseToken).run();
  } finally {
    await env.DB.prepare(`UPDATE orders SET ${leaseColumn} = 0, ${tokenColumn} = NULL
      WHERE id = ? AND ${tokenColumn} = ?`).bind(order.id, leaseToken).run();
  }
}

async function paidResponse(context: Context, order: Order) {
  const delivery = notifyFormspree(context.env, order, true).catch(() => {
    // The durable paid row remains pending for the scheduled recovery pass.
  });
  if (context.waitUntil) context.waitUntil(delivery);
  else await delivery;
  return json(confirmation(order));
}

// Cloudflare Pages cannot run scheduled handlers. A single cron Worker shares D1
// and this delivery code, without an HTTP endpoint or an additional data store.
export async function recoverPaidNotifications(env: Pick<Env, 'DB'>) {
  const now = Date.now();
  const pending = await env.DB.prepare(`SELECT * FROM orders WHERE status = 'paid'
    AND formspree_paid_status != 'sent' AND formspree_paid_lease_until < ?
    ORDER BY formspree_paid_attempted_at, paid_at LIMIT 10`).bind(now).all<Order>();
  let failed = 0;
  for (const order of pending.results) {
    try { await notifyFormspree(env, order, true); }
    catch { failed++; }
  }
  await env.DB.prepare('DELETE FROM payment_rate_limits WHERE window_start < ?')
    .bind(now - 86400000).run();
  return { examined: pending.results.length, failed };
}

function clientNetwork(request: Request) {
  let ip = request.headers.get('CF-Connecting-IP');
  // Cloudflare Pseudo IPv4 overwrite mode preserves the real IPv6 here.
  if (ip && /^(?:24[0-9]|25[0-5])\./.test(ip)) ip = request.headers.get('CF-Connecting-IPv6');
  if (!ip && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname)) return '127.0.0.1';
  if (ip && /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(ip) &&
      ip.split('.').every(part => Number(part) <= 255)) {
    return ip.split('.').map(Number).join('.');
  }
  if (ip?.includes(':')) {
    try {
      const canonical = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
      const [left, right] = canonical.split('::');
      const before = left ? left.split(':') : [];
      const after = right ? right.split(':') : [];
      const groups = [...before, ...Array(8 - before.length - after.length).fill('0'), ...after]
        .map(group => parseInt(group, 16));
      if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 65535) {
        return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.');
      }
      // Aggregate IPv6 addresses within a /64 so address rotation stays limited.
      return groups.slice(0, 4).map(group => group.toString(16)).join(':') + '::/64';
    } catch { /* Reject a malformed trusted edge header. */ }
  }
  throw new HttpError(503, 'Client network could not be verified. Please retry.');
}

async function consumeLimit(env: Env, key: string, windowMs: number, limit: number) {
  const start = Math.floor(Date.now() / windowMs) * windowMs;
  const claimed = await env.DB.prepare(`INSERT INTO payment_rate_limits (key, window_start, count)
    VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET
    count = CASE WHEN window_start < excluded.window_start THEN 1 ELSE count + 1 END,
    window_start = MAX(window_start, excluded.window_start)
    WHERE window_start < excluded.window_start OR count < ?
    RETURNING key`).bind(key, start, limit).first<{ key: string }>();
  if (!claimed) {
    const retryAfter = Math.max(1, Math.ceil((start + windowMs - Date.now()) / 1000));
    throw new HttpError(429, 'Too many order requests. Please retry later.', retryAfter);
  }
}
async function networkKey(env: Env, request: Request) {
  // Pepper low-entropy IPs and email addresses rather than storing identifiers.
  return hash(env.PAYPAL_CLIENT_SECRET + '|network|' + clientNetwork(request));
}

async function attachCreatedOrder(env: Env, order: Order, remote: any) {
  checkProviderOrder({ ...order, paypal_order_id: remote.id }, remote, env);
  const approval = ['COMPLETED', 'APPROVED'].includes(remote.status) ? null : approvalURL(remote);
  const updated = await env.DB.prepare(`UPDATE orders SET paypal_order_id = ?, paypal_approval_url = ?, status = 'ready'
    WHERE id = ? AND payment_provider = 'paypal' AND status != 'paid'
    AND (paypal_order_id IS NULL OR paypal_order_id = ?) RETURNING *`)
    .bind(remote.id, approval, order.id, remote.id).first<Order>();
  // A capture webhook may have marked the row paid concurrently. Never overwrite it.
  const saved = updated || await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(order.id).first<Order>();
  if (saved?.paypal_order_id !== remote.id) throw new HttpError(409, 'Payment order requires merchant review.');
  return saved;
}
// D1 batch is a single transaction. Each denied bucket deliberately violates
// the existing positive-count CHECK, rolling back every quota and the insert.
// Never parallelize separate quota writes: a denied network must not drain global.
async function prepareFresh(env: Env, id: string, accessHash: string, intake: string, email: string, network: string) {
  const now=Date.now(), start=Math.floor(now/3600000)*3600000;
  const emailKey=await hash(env.PAYPAL_CLIENT_SECRET+'|email|'+email.toLowerCase());
  const limits=[['new:network:'+network,5],['new:email:'+emailKey,3],['new:global',100]] as const;
  const statements=limits.map(([key,limit])=>env.DB.prepare(`INSERT INTO payment_rate_limits(key,window_start,count)
    VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET
    count=CASE WHEN window_start < excluded.window_start THEN 1 WHEN count < ? THEN count+1 ELSE 0 END,
    window_start=MAX(window_start,excluded.window_start) RETURNING key`).bind(key,start,limit));
  const providerToken=crypto.randomUUID(), intakeToken=crypto.randomUUID();
  statements.push(env.DB.prepare(`INSERT INTO orders(id,access_hash,intake_json,intake_email,created_at,
    payment_provider,paypal_environment,paypal_merchant_id,status,paypal_create_attempted_at,
    paypal_create_lease_until,paypal_create_lease_token,formspree_lease_until,formspree_lease_token)
    VALUES(?,?,?,?,?,'paypal','sandbox',?,'creating',?,?,?,?,?)
    ON CONFLICT(access_hash) DO NOTHING RETURNING *`)
    .bind(id,accessHash,intake,email,now,env.PAYPAL_MERCHANT_ID,now,now+120000,providerToken,now+120000,intakeToken));
  try {
    const result=await env.DB.batch<Order>(statements);
    return {order:result[3].results[0] || null,providerToken,intakeToken};
  } catch(error) {
    if (/CHECK constraint failed: count > 0/.test(String(error))) {
      throw new HttpError(429,'Too many order requests. Please retry later.',Math.max(1,Math.ceil((start+3600000-Date.now())/1000)));
    }
    throw error;
  }
}
async function finishFresh(env: Env, order: Order, claim: {providerToken:string;intakeToken:string},
  remote: any | null, notified: boolean) {
  const approval=remote && !['COMPLETED','APPROVED'].includes(remote.status) ? approvalURL(remote) : null;
  const saved=await env.DB.prepare(`UPDATE orders SET
    paypal_order_id=COALESCE(?,paypal_order_id), paypal_approval_url=CASE WHEN ? IS NULL THEN paypal_approval_url ELSE ? END,
    status=CASE WHEN status='paid' THEN status WHEN ? IS NOT NULL THEN 'ready' ELSE status END,
    formspree_status=CASE WHEN ?=1 THEN 'sent' ELSE formspree_status END,
    paypal_create_lease_until=0,paypal_create_lease_token=NULL,formspree_lease_until=0,formspree_lease_token=NULL
    WHERE id=? AND paypal_create_lease_token=? AND formspree_lease_token=?
    AND (? IS NULL OR paypal_order_id IS NULL OR paypal_order_id=?) RETURNING *`)
    .bind(remote?.id||null,remote?.id||null,approval,remote?.id||null,notified?1:0,order.id,
      claim.providerToken,claim.intakeToken,remote?.id||null,remote?.id||null).first<Order>();
  if (!saved) throw new HttpError(409,'Your payment is being reconciled. Please retry shortly.');
  return saved;
}
async function create(context: Context, data: Record<string, any>, accessHash: string, network: string, api: PayPalAPI) {
  const { env } = context;
  const answers = validateIntake(data.answers || {});
  const intake = JSON.stringify(answers);
  let existing = await findOrder(env, accessHash);
  let targetHash = accessHash;
  let targetId = 'CS-' + crypto.randomUUID().replaceAll('-', '');
  if (existing?.payment_provider === 'razorpay' && existing.status !== 'paid') {
    if (existing.intake_json !== intake) throw new HttpError(409, 'This order already has saved answers. Restore them before retrying.');
    requireReconciledLegacy(existing, env);
    // Stable ID + unique scoped hash give this reconciled intake one PayPal
    // successor across tabs, retries and lost replies, without changing history.
    targetId = 'CS-PP-' + existing.id.slice(3);
    targetHash = await paypalAccessHash(accessHash);
    existing = await env.DB.prepare('SELECT * FROM orders WHERE access_hash = ?').bind(targetHash).first<Order>();
  }
  let initial: {providerToken:string;intakeToken:string} | undefined;
  if (!existing) {
    const prepared=await prepareFresh(env,targetId,targetHash,intake,answers.email,network);
    existing=prepared.order;
    if (existing) initial=prepared;
  }
  let order = existing || (await findOrder(env, accessHash))!;
  if (order.intake_json !== intake) throw new HttpError(409, 'This order already has saved answers. Restore them before retrying.');
  if (await reconcile(env, order, api)) return paidResponse(context, (await findOrder(env, accessHash))!);
  if (!order.paypal_order_id) {
    const freshCreate = !!initial || order.paypal_create_attempted_at === 0;
    const release = initial ? async () => {} : await claimProvider(env, order, 'create');
    let canRedirect = false;
    try {
      // Intake is already durable. These independent operations can overlap,
      // but both must succeed before redirect; no cron deployment is assumed.
      const [created, notified] = await Promise.allSettled([
        (async () => {
          const remote = await api('/v2/checkout/orders', { method: 'POST', body: JSON.stringify({
            intent: 'CAPTURE', purchase_units: [{ reference_id: order.id, custom_id: order.id, invoice_id: order.id,
              description: 'CTRLSEQ upfront payment', amount: { currency_code: currency, value: '124.50' },
              payee: { merchant_id: order.paypal_merchant_id } }],
            payment_source: { paypal: { experience_context: { brand_name: 'CTRLSEQ', shipping_preference: 'NO_SHIPPING',
              landing_page: 'GUEST_CHECKOUT',
              user_action: 'PAY_NOW', return_url: 'https://ctrlseq.com/intake?paypal=return',
              cancel_url: 'https://ctrlseq.com/intake?paypal=cancel' } } },
          }) }, 'C-' + order.id);
          if (!providerId.test(remote.id || '')) throw new HttpError(409, 'Payment order requires merchant review.');
          // Prefer:return=representation is a canonical authenticated response.
          // Read again only when the provider actually returned a sparse body.
          const unit = remote.purchase_units?.[0];
          const complete = remote.intent !== undefined && unit?.amount !== undefined &&
            unit.reference_id !== undefined && unit.custom_id !== undefined && unit.invoice_id !== undefined &&
            unit.payee?.merchant_id !== undefined && remote.status !== undefined && Array.isArray(remote.links);
          const canonical = freshCreate && complete ? remote : await api('/v2/checkout/orders/' + encodeURIComponent(remote.id));
          checkProviderOrder({...order,paypal_order_id:canonical.id},canonical,env);
          if (!['COMPLETED','APPROVED'].includes(canonical.status)) approvalURL(canonical);
          const saved = initial ? order : await attachCreatedOrder(env, order, canonical);
          return { saved, canonical, unapproved: ['CREATED', 'PAYER_ACTION_REQUIRED', 'SAVED'].includes(canonical.status) &&
            !canonical.purchase_units[0].payments?.captures?.length };
        })(),
        initial ? sendFormspree(order,false,context.timings) : notifyFormspree(env, order, false, context.timings),
      ]);
      if (initial) {
        order=await finishFresh(env,order,initial,created.status==='fulfilled'?created.value.canonical:null,notified.status==='fulfilled');
      }
      if (created.status === 'rejected') throw created.reason;
      if (notified.status === 'rejected') throw notified.reason;
      if (!initial) order = created.value.saved;
      canRedirect = created.value.unapproved && order.status !== 'paid';
    } finally { await release(); }
    if (!canRedirect && await reconcile(env, order, api)) return paidResponse(context, (await findOrder(env, accessHash))!);
  } else {
    await notifyFormspree(env, order, false, context.timings);
  }
  if (!order.paypal_approval_url) throw new HttpError(409, 'Payment confirmation is pending. Please retry shortly.');
  // Revalidate persisted redirects too. Approval is never inferred from a browser callback.
  const url = approvalURL({ id: order.paypal_order_id, links: [{ rel: 'approve', method: 'GET', href: order.paypal_approval_url }] });
  return json({ orderId: order.id, status: 'ready', paypalOrderId: order.paypal_order_id,
    approvalUrl: url, amount, currency });
}
async function webhook(request: Request, env: Env, api: PayPalAPI) {
  const raw = await bodyText(request, 262144);
  const headers = request.headers;
  const values = ['paypal-auth-algo', 'paypal-cert-url', 'paypal-transmission-id', 'paypal-transmission-sig', 'paypal-transmission-time']
    .map(name => headers.get(name) || '');
  if (values.some(value => !value || value.length > 2048) || values[0] !== 'SHA256withRSA') {
    throw new HttpError(401, 'Invalid webhook signature.');
  }
  try {
    const cert = new URL(values[1]);
    if (cert.protocol !== 'https:' || !['api.sandbox.paypal.com', 'api-m.sandbox.paypal.com'].includes(cert.hostname) ||
        cert.username || cert.password || cert.port || !/^\/v1\/notifications\/certs\/[A-Za-z0-9-]+$/.test(cert.pathname) || cert.search || cert.hash) throw new Error();
  } catch { throw new HttpError(401, 'Invalid webhook certificate.'); }
  let event;
  try { event = JSON.parse(raw); } catch { throw new HttpError(400, 'Invalid webhook.'); }
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new HttpError(400, 'Invalid webhook.');
  const verified = await api('/v1/notifications/verify-webhook-signature', { method: 'POST', body: JSON.stringify({
    auth_algo: values[0], cert_url: values[1], transmission_id: values[2], transmission_sig: values[3],
    transmission_time: values[4], webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event,
  }) });
  if (verified.verification_status !== 'SUCCESS') throw new HttpError(401, 'Invalid webhook signature.');
  if (!['CHECKOUT.ORDER.APPROVED', 'PAYMENT.CAPTURE.COMPLETED'].includes(event.event_type)) return json({ received: true });
  const approved = event.event_type === 'CHECKOUT.ORDER.APPROVED';
  const remoteId = approved ? event.resource?.id : event.resource?.supplementary_data?.related_ids?.order_id;
  if (!providerId.test(remoteId || '')) throw new HttpError(400, 'Missing payment order.');
  const remote = await api('/v2/checkout/orders/' + encodeURIComponent(remoteId));
  if (remote.id !== remoteId) throw new HttpError(409, 'Payment order could not be verified.');
  let order = await env.DB.prepare('SELECT * FROM orders WHERE paypal_order_id = ?').bind(remoteId).first<Order>();
  if (!order) {
    // Recover only an existing PayPal create attempt, using canonical ownership metadata.
    const id = remote.purchase_units?.[0]?.custom_id;
    const pending = await env.DB.prepare(`SELECT * FROM orders WHERE id = ? AND payment_provider = 'paypal'
      AND status = 'creating' AND paypal_order_id IS NULL AND paypal_create_attempted_at > 0`).bind(id || '').first<Order>();
    if (!pending) throw new HttpError(503, 'Order association requires merchant review.');
    await attachCreatedOrder(env, pending, remote);
    order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(pending.id).first<Order>();
  }
  checkProviderOrder(order!, remote, env);
  if (!approved && (remote.purchase_units[0].payments?.captures?.length !== 1 ||
      remote.purchase_units[0].payments.captures[0].id !== event.resource?.id)) {
    throw new HttpError(409, 'Payment capture could not be verified.');
  }
  if (!await reconcile(env, order!, api)) throw new HttpError(409, 'Payment confirmation is pending.');
  const paidOrder = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(order!.id).first<Order>();
  await notifyFormspree(env, paidOrder!, true);
  return json({ received: true });
}
async function handleRequest(context: Context) {
  const { request, env } = context;
  try {
    const path = new URL(request.url).pathname;
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    if (['/api/payments/webhook', '/api/payments/verify'].includes(path)) return json({ error: 'This payment provider is retired.' }, 410);
    if (!['/api/payments/create', '/api/payments/status', '/api/payments/capture', '/api/payments/paypal/webhook'].includes(path)) return json({ error: 'Not found.' }, 404);
    if (!env.DB || !env.PAYPAL_CLIENT_ID?.trim() || !env.PAYPAL_CLIENT_SECRET?.trim() ||
        !/^[A-Z0-9]{13}$/.test(env.PAYPAL_MERCHANT_ID || '') || !/^[A-Za-z0-9-]{5,64}$/.test(env.PAYPAL_WEBHOOK_ID || '')) {
      throw new HttpError(503, 'Sandbox payments are not configured. Please contact CTRLSEQ.');
    }
    const api = paypal(env, context.timings);
    if (path === '/api/payments/paypal/webhook') return await webhook(request, env, api);
    if (request.headers.get('origin') !== new URL(request.url).origin ||
        !request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(403, 'Request rejected.');
    let network = '';
    if (path.endsWith('/create')) {
      network = await networkKey(env, request);
      await consumeLimit(env, 'requests:network:' + network, 60000, 30);
    }
    let data;
    try { data = JSON.parse(await bodyText(request, 40000)); } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'Invalid request.');
    }
    if (!data || typeof data.accessToken !== 'string' || !/^[a-f0-9]{64}$/.test(data.accessToken)) throw new HttpError(401, 'Order access required.');
    const accessHash = await hash(data.accessToken);
    if (path.endsWith('/create')) return await create(context, data, accessHash, network, api);
    const order = await findOrder(env, accessHash);
    // A browser may still hold the legacy ID if the handoff response was lost.
    // Status can resolve that alias only with the original private capability.
    const previousId = order ? previousOrderId(order) : null;
    const handoffStatus = path.endsWith('/status') && order?.payment_provider === 'paypal' &&
      previousId !== null && previousId === data.orderId;
    if (!order || (order.id !== data.orderId && !handoffStatus)) throw new HttpError(404, 'Order not found.');
    if (path.endsWith('/capture') && (!providerId.test(data.paypalOrderId || '') || data.paypalOrderId !== order.paypal_order_id)) {
      throw new HttpError(409, 'Payment order could not be verified.');
    }
    if (await reconcile(env, order, api)) {
      const paid = await findOrder(env, accessHash);
      return paidResponse(context, paid!);
    }
    return json({ orderId: order.id, status: 'pending' });
  } catch (error) {
    return failure(error, request);
  }
}

// Aggregate timings only: no secrets, identifiers, answers, URLs or provider bodies.
export async function onRequest(context: Context) {
  try {
    const start = performance.now();
    const timings: Timings = {};
    const env = { ...context.env, ...(context.env.DB ? { DB: timedDatabase(context.env.DB, timings) } : {}) };
    const response = await handleRequest({ request: context.request, env, timings,
      waitUntil: context.waitUntil ? work => context.waitUntil!(work) : undefined });
    const colo=(context.request as Request & {cf?:{colo?:string}}).cf?.colo;
    if (colo && /^[A-Z]{3}$/.test(colo)) timings['ingress_'+colo.toLowerCase()]={duration:0,count:1};
    const metrics = Object.entries(timings).map(([name, metric]) =>
      `${name};dur=${metric.duration.toFixed(1)};desc="${metric.count} calls"`);
    metrics.push(`checkout;dur=${(performance.now() - start).toFixed(1)}`);
    response.headers.set('Server-Timing', metrics.join(', '));
    return response;
  } catch (error) {
    // Include setup/instrumentation failures in the API's JSON boundary too.
    return failure(error, context.request);
  }
}
