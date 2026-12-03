interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Env {
  DB: { prepare(sql: string): Statement };
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
}
interface Context { request: Request; env: Env; waitUntil?(work: Promise<unknown>): void }
interface Order {
  id: string;
  intake_json: string;
  intake_email: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  status: string;
  formspree_status: string;
  formspree_paid_status: string;
}
interface Payment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  captured: boolean;
  email?: string;
}
interface ProviderOrder {
  id: string;
  receipt: string;
  amount: number;
  currency: string;
  status: string;
  amount_paid: number;
  notes: { ctrlseq_order_id?: string };
}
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
async function hash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
    byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function validSignature(secret: string, data: string, signature: string) {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = new Uint8Array(signature.match(/../g)!.map(byte => parseInt(byte, 16)));
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(data));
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
async function provider(env: Env, path: string, init: RequestInit = {}) {
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    ...init, headers: {
      Authorization: 'Basic ' + btoa(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET),
      'Content-Type': 'application/json',
    }, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new HttpError(502, 'Payment service is unavailable. Please retry.');
  return response.json() as Promise<any>;
}
async function findOrder(env: Env, accessHash: string) {
  return env.DB.prepare('SELECT * FROM orders WHERE access_hash = ?').bind(accessHash).first<Order>();
}
function checkProviderOrder(order: Order, remote: ProviderOrder) {
  if (remote.id !== order.razorpay_order_id || remote.receipt !== order.id ||
      remote.notes?.ctrlseq_order_id !== order.id || remote.amount !== amount || remote.currency !== currency) {
    throw new HttpError(409, 'Payment order could not be verified.');
  }
}
async function markCaptured(env: Env, order: Order, payment: Payment, remote: ProviderOrder) {
  checkProviderOrder(order, remote);
  if (!/^pay_[A-Za-z0-9]+$/.test(payment.id) || payment.order_id !== order.razorpay_order_id ||
      payment.amount !== amount || payment.currency !== currency ||
      payment.status !== 'captured' || payment.captured !== true || remote.status !== 'paid' || remote.amount_paid !== amount) {
    throw new HttpError(409, 'Payment capture is not confirmed. Please retry shortly.');
  }
  await env.DB.prepare(`UPDATE orders SET status = 'paid', razorpay_payment_id = ?, payment_email = ?,
    outstanding_balance = 12450, paid_at = COALESCE(paid_at, ?)
    WHERE id = ? AND (razorpay_payment_id IS NULL OR razorpay_payment_id = ?)`)
    .bind(payment.id, payment.email || null, Date.now(), order.id, payment.id).run();
  const saved = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(order.id).first<Order>();
  if (saved?.razorpay_payment_id !== payment.id) throw new HttpError(409, 'Payment requires merchant review.');
}
async function reconcile(env: Env, order: Order) {
  if (!order.razorpay_order_id || order.status === 'paid') return order.status === 'paid';
  const remote: ProviderOrder = await provider(env, 'orders/' + encodeURIComponent(order.razorpay_order_id));
  checkProviderOrder(order, remote);
  if (remote.status !== 'paid') return false;
  const payments = await provider(env, 'orders/' + encodeURIComponent(order.razorpay_order_id) + '/payments');
  const captured = payments.items?.filter((payment: Payment) => payment.status === 'captured');
  if (captured?.length !== 1) throw new HttpError(409, 'Payment requires merchant review.');
  await markCaptured(env, order, captured[0], remote);
  return true;
}
function confirmation(order: Order) {
  return { orderId: order.id, status: 'paid', amount, currency, outstandingBalance: 12450 };
}

// Claims and fenced acknowledgements coordinate webhooks, callbacks, and recovery.
// Formspree delivery still has an unavoidable send/ack crash window.
async function notifyFormspree(env: Pick<Env, 'DB'>, order: Order, paid = false) {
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
    const response = await fetch('https://formspree.io/f/mljbqbjn', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...JSON.parse(claimed.intake_json), ctrlseq_order_id: claimed.id,
        notification_id: (paid ? 'paid:' : 'intake:') + claimed.id,
        payment_status: paid ? 'paid' : 'pending', amount_due: paid ? '0.00' : '124.50', currency, total: '249.00',
        amount_paid: paid ? '124.50' : '0.00', outstanding_balance: paid ? '124.50' : '249.00',
        razorpay_order_id: claimed.razorpay_order_id, razorpay_payment_id: claimed.razorpay_payment_id }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new HttpError(502, 'Your answers are saved. Please retry to continue to payment.');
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
  return hash(env.RAZORPAY_KEY_SECRET + '|network|' + clientNetwork(request));
}

async function attachCreatedOrder(env: Env, order: Order, remote: ProviderOrder) {
  checkProviderOrder({ ...order, razorpay_order_id: remote.id }, remote);
  if (!/^order_[A-Za-z0-9]+$/.test(remote.id)) throw new HttpError(409, 'Invalid payment order.');
  await env.DB.prepare("UPDATE orders SET razorpay_order_id = ?, status = 'ready' WHERE id = ? AND status = 'creating' AND razorpay_order_id IS NULL")
    .bind(remote.id, order.id).run();
}
async function create(context: Context, data: Record<string, any>, accessHash: string, network: string) {
  const { env } = context;
  const answers = validateIntake(data.answers || {});
  const intake = JSON.stringify(answers);
  if (!await findOrder(env, accessHash)) {
    await consumeLimit(env, 'new:network:' + network, 3600000, 5);
    const emailKey = await hash(env.RAZORPAY_KEY_SECRET + '|email|' + answers.email.toLowerCase());
    await consumeLimit(env, 'new:email:' + emailKey, 3600000, 3);
    await consumeLimit(env, 'new:global', 3600000, 100);
  }
  await env.DB.prepare(`INSERT INTO orders (id, access_hash, intake_json, intake_email, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(access_hash) DO NOTHING`)
    .bind('CS-' + crypto.randomUUID().replaceAll('-', ''), accessHash, intake, answers.email, Date.now()).run();
  let order = (await findOrder(env, accessHash))!;
  if (order.intake_json !== intake) throw new HttpError(409, 'This order already has saved answers. Restore them before retrying.');
  if (!order.razorpay_order_id && order.status === 'creating') {
    const matches = await provider(env, 'orders?receipt=' + encodeURIComponent(order.id));
    if (matches.items?.length !== 1) throw new HttpError(409, 'Your payment order requires merchant reconciliation. Please contact CTRLSEQ.');
    await attachCreatedOrder(env, order, matches.items[0]);
    order = (await findOrder(env, accessHash))!;
  }
  if (await reconcile(env, order)) return paidResponse(context, order);
  await notifyFormspree(env, order);
  if (!order.razorpay_order_id) {
    const claimed = await env.DB.prepare("UPDATE orders SET status = 'creating' WHERE id = ? AND status = 'pending'")
      .bind(order.id).run();
    if (!claimed.meta.changes) {
      throw new HttpError(409, 'Your payment order is being reconciled. Please retry later or contact CTRLSEQ.');
    }
    // Never repeat an ambiguous create request. Merchant reconciliation is
    // required after a lost reply because Orders has no idempotency key.
    const remote: ProviderOrder = await provider(env, 'orders', { method: 'POST', body: JSON.stringify({
      amount, currency, receipt: order.id, partial_payment: false, notes: { ctrlseq_order_id: order.id },
    }) });
    if (!/^order_[A-Za-z0-9]+$/.test(remote.id) || remote.receipt !== order.id ||
        remote.amount !== amount || remote.currency !== currency || remote.notes?.ctrlseq_order_id !== order.id) {
      throw new HttpError(502, 'Payment order requires merchant review.');
    }
    await attachCreatedOrder(env, order, remote);
    order = (await findOrder(env, accessHash))!;
  }
  return json({ orderId: order.id, status: 'ready', razorpayOrderId: order.razorpay_order_id,
    keyId: env.RAZORPAY_KEY_ID, amount, currency });
}
async function webhook(request: Request, env: Env) {
  const raw = await bodyText(request, 262144);
  if (!await validSignature(env.RAZORPAY_WEBHOOK_SECRET, raw, request.headers.get('x-razorpay-signature') || '')) {
    throw new HttpError(401, 'Invalid webhook signature.');
  }
  const event = JSON.parse(raw);
  if (!['payment.captured', 'order.paid'].includes(event.event)) return json({ received: true });
  const paymentId = event.payload?.payment?.entity?.id;
  if (typeof paymentId !== 'string' || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new HttpError(400, 'Missing payment.');
  const payment: Payment = await provider(env, 'payments/' + paymentId);
  if (payment.id !== paymentId) throw new HttpError(409, 'Payment could not be verified.');
  const remote: ProviderOrder = await provider(env, 'orders/' + encodeURIComponent(payment.order_id));
  let order = await env.DB.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?')
    .bind(payment.order_id).first<Order>();
  if (!order) {
    const pending = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND status = 'creating' AND razorpay_order_id IS NULL")
      .bind(remote.receipt).first<Order>();
    if (!pending) throw new HttpError(503, 'Order association is pending merchant reconciliation.');
    await attachCreatedOrder(env, pending, remote);
    order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(pending.id).first<Order>();
  }
  await markCaptured(env, order!, payment, remote);
  const paidOrder = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(order!.id).first<Order>();
  await notifyFormspree(env, paidOrder!, true);
  return json({ received: true });
}
export async function onRequest(context: Context) {
  const { request, env } = context;
  try {
    const path = new URL(request.url).pathname;
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    if (!env.DB || !/^rzp_test_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID || '') ||
        !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) {
      throw new HttpError(503, 'Test payments are not configured. Please contact CTRLSEQ.');
    }
    if (path === '/api/payments/webhook') return await webhook(request, env);
    if (!['/api/payments/create', '/api/payments/status', '/api/payments/verify'].includes(path)) return json({ error: 'Not found.' }, 404);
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
    if (path.endsWith('/create')) return await create(context, data, accessHash, network);
    const order = await findOrder(env, accessHash);
    if (!order || order.id !== data.orderId) throw new HttpError(404, 'Order not found.');
    if (path.endsWith('/status')) {
      if (await reconcile(env, order)) return paidResponse(context, order);
      return json({ orderId: order.id, status: 'pending' });
    }
    if (!/^pay_[A-Za-z0-9]+$/.test(data.razorpay_payment_id || '') ||
        data.razorpay_order_id !== order.razorpay_order_id ||
        !await validSignature(env.RAZORPAY_KEY_SECRET,
          order.razorpay_order_id + '|' + data.razorpay_payment_id, data.razorpay_signature || '')) {
      throw new HttpError(401, 'Payment signature could not be verified.');
    }
    const payment = await provider(env, 'payments/' + data.razorpay_payment_id);
    if (payment.id !== data.razorpay_payment_id) throw new HttpError(409, 'Payment could not be verified.');
    const remote = await provider(env, 'orders/' + encodeURIComponent(order.razorpay_order_id!));
    await markCaptured(env, order, payment, remote);
    return paidResponse(context, order);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status,
      error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {});
    return json({ error: 'Your order could not be confirmed. Please retry shortly.' }, 503);
  }
}
