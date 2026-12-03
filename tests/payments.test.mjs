import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import ts from 'typescript';

const source = readFileSync(new URL('../functions/api/payments/[[path]].ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { onRequest, recoverPaidNotifications } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const migration = readFileSync(new URL('../migrations/0001_orders.sql', import.meta.url), 'utf8');
const nativeFetch = globalThis.fetch;
const token = 'a'.repeat(64);
const answers = { landing_page_url: 'https://example.com', ideal_buyer: 'Consultants', conversion_action: 'Book a call', email: 'intake@example.com' };
const sign = (key, data) => createHmac('sha256', key).update(data).digest('hex');

function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(migration);
  sql.exec(readFileSync(new URL('../migrations/0002_abuse_and_notification_recovery.sql', import.meta.url), 'utf8'));
  let databaseQueries = 0;
  const DB = { prepare(query) {
    databaseQueries++;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() { return sql.prepare(query).get(...values) || null; },
      async all() { return { results: sql.prepare(query).all(...values) }; },
      async run() { return { meta: { changes: Number(sql.prepare(query).run(...values).changes) } }; },
    };
  } };
  const env = { DB, RAZORPAY_KEY_ID: 'rzp_test_fixture', RAZORPAY_KEY_SECRET: 'fixture-secret', RAZORPAY_WEBHOOK_SECRET: 'fixture-webhook' };
  let remote, payment;
  const state = { creates: 0, notifications: [], lostCreate: false, formFailure: false };
  globalThis.fetch = async (url, init = {}) => {
    if (url === 'https://formspree.io/f/mljbqbjn') {
      state.notifications.push(JSON.parse(init.body));
      return Response.json({}, { status: state.formFailure ? 500 : 200 });
    }
    assert.match(url, /^https:\/\/api\.razorpay\.com\/v1\//);
    assert.equal(init.headers.Authorization, 'Basic ' + btoa('rzp_test_fixture:fixture-secret'));
    if (url.endsWith('/orders') && init.method === 'POST') {
      state.creates++;
      remote = { ...JSON.parse(init.body), id: 'order_fixture', status: 'created', amount_paid: 0 };
      if (state.lostCreate) throw new Error('Connection lost after provider created the order');
      return Response.json(remote);
    }
    if (url.endsWith('/payments/pay_fixture')) return Response.json(payment);
    if (url.includes('/orders?receipt=')) return Response.json({ items: state.missingReceipt ? [] : [remote] });
    if (url.endsWith('/orders/order_fixture/payments')) return Response.json({ items: [payment] });
    if (url.endsWith('/orders/order_fixture')) return Response.json(remote);
    throw new Error('Unexpected fetch ' + url);
  };
  const call = async (path, body = {}, extra = {}) => {
    const response = await onRequest({ env, request: new Request('https://ctrlseq.com/api/payments/' + path, {
      method: 'POST', headers: { Origin: 'https://ctrlseq.com', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10', ...extra },
      body: JSON.stringify({ accessToken: token, ...body }),
    }) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  const create = () => call('create', { answers });
  const row = () => sql.prepare('SELECT * FROM orders').get();
  const capture = (changes = {}) => {
    remote.status = 'paid'; remote.amount_paid = 12450;
    payment = { id: 'pay_fixture', order_id: remote.id, amount: 12450, currency: 'USD', status: 'captured', captured: true, email: 'payment@example.com', ...changes };
  };
  const verify = (changes = {}) => call('verify', { orderId: row().id, razorpay_order_id: 'order_fixture', razorpay_payment_id: 'pay_fixture',
    razorpay_signature: sign(env.RAZORPAY_KEY_SECRET, 'order_fixture|pay_fixture'), ...changes });
  const webhook = async (event = 'payment.captured', signature, whitespace = '') => {
    const raw = JSON.stringify({ event, payload: { payment: { entity: { id: 'pay_fixture' } } } }) + whitespace;
    const response = await onRequest({ env, request: new Request('https://ctrlseq.com/api/payments/webhook', {
      method: 'POST', headers: { 'x-razorpay-signature': signature ?? sign(env.RAZORPAY_WEBHOOK_SECRET, raw) }, body: raw,
    }) });
    return response.status;
  };
  return { env, state, call, create, capture, verify, webhook, row, sql, get remote() { return remote; }, get databaseQueries() { return databaseQueries; } };
}
test.afterEach(() => { globalThis.fetch = nativeFetch; });

test('stores intake and shared order ID before creating exact USD deposit', async () => {
  const f = fixture(); const result = await f.create();
  assert.equal(result.status, 200);
  assert.equal(result.body.amount, 12450); assert.equal(result.body.currency, 'USD');
  assert.equal(f.state.notifications[0].ctrlseq_order_id, f.row().id);
  assert.equal(f.remote.receipt, f.row().id); assert.equal(f.remote.notes.ctrlseq_order_id, f.row().id);
  assert.equal(f.row().outstanding_balance, 24900);
  assert.ok(f.row().access_hash !== token);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.body.intake_email, undefined);
});
test('concurrent and repeated create requests create one order and one notification', async () => {
  const f = fixture();
  await Promise.all([f.create(), f.create(), f.create()]);
  const retry = await f.create();
  assert.equal(retry.status, 200); assert.equal(f.state.creates, 1); assert.equal(f.state.notifications.length, 1);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM orders').get().n, 1);
});
test('captured payment with different email is verified and only reduces balance once', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal((await f.verify()).status, 200);
  const paidAt = f.row().paid_at;
  assert.equal((await f.verify()).status, 200);
  assert.equal(f.row().paid_at, paidAt); assert.equal(f.row().outstanding_balance, 12450);
  assert.equal(f.row().intake_email, 'intake@example.com'); assert.equal(f.row().payment_email, 'payment@example.com');
});
test('invalid checkout signature and substituted order ID are rejected', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal((await f.verify({ razorpay_signature: '0'.repeat(64) })).status, 401);
  assert.equal((await f.verify({ razorpay_order_id: 'order_other' })).status, 401);
  assert.equal(f.row().status, 'ready');
});
for (const [name, changes] of [
  ['incorrect amount', { amount: 12449 }], ['incorrect currency', { currency: 'INR' }],
  ['wrong order ownership', { order_id: 'order_other' }], ['failed payment', { status: 'failed', captured: false }],
  ['authorized payment', { status: 'authorized', captured: false }],
]) {
  test(name + ' never marks paid', async () => {
    const f = fixture(); await f.create(); f.capture(changes);
    assert.equal((await f.verify()).status, 409); assert.equal(f.row().status, 'ready');
  });
}
test('cancelled or interrupted checkout reuses its order and reconciles capture', async () => {
  const f = fixture(); await f.create();
  assert.equal((await f.call('status', { orderId: f.row().id })).body.status, 'pending');
  await f.create(); assert.equal(f.state.creates, 1);
  f.capture();
  assert.equal((await f.call('status', { orderId: f.row().id })).body.status, 'paid');
  assert.equal((await f.create()).body.status, 'paid'); assert.equal(f.state.creates, 1);
});
test('duplicate and out of order captured/paid webhooks are idempotent', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal(await f.webhook('order.paid'), 200);
  const paidAt = f.row().paid_at;
  assert.equal(await f.webhook(), 200); assert.equal(await f.webhook(), 200);
  assert.equal(f.row().paid_at, paidAt); assert.equal(f.row().outstanding_balance, 12450);
  assert.equal(f.state.notifications.filter(n => n.payment_status === 'paid').length, 1);
});
test('invalid webhook HMAC and changed raw bytes are rejected', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal(await f.webhook('payment.captured', '0'.repeat(64)), 401);
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_fixture' } } } });
  assert.equal(await f.webhook('payment.captured', sign(f.env.RAZORPAY_WEBHOOK_SECRET, raw), '\n'), 401);
  assert.equal(f.row().status, 'ready');
});
test('webhook checks actual amount and provider receipt', async () => {
  const f = fixture(); await f.create(); f.capture({ amount: 1 });
  assert.equal(await f.webhook(), 409);
  f.capture(); f.remote.receipt = 'CS-other';
  assert.equal(await f.webhook(), 409); assert.equal(f.row().status, 'ready');
});
test('unknown token, wrong origin, and public reads cannot expose records', async () => {
  const f = fixture(); await f.create();
  assert.equal((await f.call('status', { orderId: f.row().id, accessToken: 'b'.repeat(64) })).status, 404);
  assert.equal((await f.call('status', { orderId: f.row().id }, { Origin: 'https://evil.example' })).status, 403);
  const response = await onRequest({ env: f.env, request: new Request('https://ctrlseq.com/api/payments/status') });
  assert.equal(response.status, 405);
});
test('invalid fields cannot create an order, and persisted answers cannot be replaced', async () => {
  const f = fixture();
  assert.equal((await f.call('create', { answers: { ...answers, email: 'invalid' } })).status, 400);
  assert.equal(f.row(), undefined);
  await f.create();
  assert.equal((await f.call('create', { answers: { ...answers, email: 'other@example.com' } })).status, 409);
});
test('lost provider creation response recovers by receipt without a second charge', async () => {
  const f = fixture(); f.state.lostCreate = true;
  assert.equal((await f.create()).status, 503); assert.equal(f.row().status, 'creating');
  assert.equal((await f.create()).status, 200); assert.equal(f.state.creates, 1);
});
test('Formspree failure retains intake and blocks checkout until notification succeeds', async () => {
  const f = fixture(); f.state.formFailure = true;
  assert.equal((await f.create()).status, 502); assert.ok(f.row().intake_json); assert.equal(f.state.creates, 0);
  f.state.formFailure = false; assert.equal((await f.create()).status, 200); assert.equal(f.state.creates, 1);
});
test('live keys are rejected', async () => {
  const f = fixture(); f.env.RAZORPAY_KEY_ID = 'rzp_live_disallowed';
  assert.equal((await f.create()).status, 503); assert.equal(f.state.creates, 0);
});

test('ambiguous creation with no receipt match stays locked', async () => {
  const f = fixture(); f.state.lostCreate = true; f.state.missingReceipt = true;
  await f.create();
  assert.equal((await f.create()).status, 409); assert.equal(f.state.creates, 1);
});
test('webhook recovers an order association after a lost creation response', async () => {
  const f = fixture(); f.state.lostCreate = true;
  await f.create(); f.capture();
  assert.equal(await f.webhook(), 200); assert.equal(f.row().status, 'paid');
});

test('paid notification failure retries through webhook without changing payment', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true;
  assert.equal(await f.webhook(), 502);
  assert.equal(f.row().status, 'paid'); assert.equal(f.row().formspree_paid_status, 'pending');
  f.state.formFailure = false;
  assert.equal(await f.webhook(), 200); assert.equal(f.row().formspree_paid_status, 'sent');
});

const rotatingToken = number => number.toString(16).padStart(64, '0');
const newAnswers = number => ({ ...answers, email: 'client' + number + '@example.com' });

test('rotating tokens and spoofed forwarding headers cannot bypass the network limit', async () => {
  const f = fixture(); f.state.lostCreate = true;
  for (let index = 1; index <= 5; index++) {
    const result = await f.call('create', { accessToken: rotatingToken(index), answers: newAnswers(index) },
      { 'X-Forwarded-For': '192.0.2.' + index, 'X-Real-IP': '192.0.2.' + index });
    assert.equal(result.status, 503);
  }
  const blocked = await f.call('create', { accessToken: rotatingToken(6), answers: newAnswers(6) },
    { 'X-Forwarded-For': '198.51.100.99', 'X-Real-IP': '198.51.100.99' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal(f.state.creates, 5); assert.equal(f.state.notifications.length, 5);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM orders').get().n, 5);
  const keys = f.sql.prepare('SELECT key FROM payment_rate_limits').all().map(row => row.key);
  assert.equal(keys.some(key => key.includes('203.0.113') || key.includes('@example.com')), false);
});
test('concurrent rotating submissions cannot exceed the atomic network limit', async () => {
  const f = fixture(); f.state.lostCreate = true;
  const results = await Promise.all(Array.from({ length: 12 }, (_, index) =>
    f.call('create', { accessToken: rotatingToken(index + 1), answers: newAnswers(index) })));
  assert.equal(results.filter(result => result.status === 429).length, 7);
  assert.equal(f.state.creates, 5); assert.equal(f.state.notifications.length, 5);
});
test('email limit survives token, IP, and email case rotation', async () => {
  const f = fixture(); f.state.lostCreate = true;
  for (let index = 1; index <= 4; index++) {
    const result = await f.call('create', {
      accessToken: rotatingToken(index), answers: { ...answers, email: index % 2 ? 'INTAKE@example.com' : 'intake@EXAMPLE.COM' },
    }, { 'CF-Connecting-IP': '192.0.2.' + index });
    assert.equal(result.status, index <= 3 ? 503 : 429);
  }
  assert.equal(f.state.creates, 3);
});
test('IPv6 address rotation within a /64 shares the new-order limit', async () => {
  const f = fixture(); f.state.lostCreate = true;
  for (let index = 1; index <= 6; index++) {
    const address = index % 2 ? '2001:db8:beef:0001::' + index : '2001:db8:beef:1:0:0:0:' + index;
    const result = await f.call('create', { accessToken: rotatingToken(index), answers: newAnswers(index) },
      { 'CF-Connecting-IP': address });
    assert.equal(result.status, index <= 5 ? 503 : 429);
  }
});
test('IPv4 and IPv4-mapped IPv6 use the same network limit', async () => {
  const f = fixture(); f.state.lostCreate = true;
  for (let index = 1; index <= 6; index++) {
    const result = await f.call('create', { accessToken: rotatingToken(index), answers: newAnswers(index) },
      { 'CF-Connecting-IP': index % 2 ? '203.0.113.10' : '::ffff:203.0.113.10' });
    assert.equal(result.status, index <= 5 ? 503 : 429);
  }
});
test('global cap bounds distributed new orders with distinct emails and networks', async () => {
  const f = fixture(); f.state.lostCreate = true;
  for (let index = 1; index <= 101; index++) {
    const result = await f.call('create', { accessToken: rotatingToken(index), answers: newAnswers(index) },
      { 'CF-Connecting-IP': '192.0.2.' + index });
    assert.equal(result.status, index <= 100 ? 503 : 429);
  }
  assert.equal(f.state.creates, 100); assert.equal(f.state.notifications.length, 100);
});
test('missing or malformed edge network identity fails closed before side effects', async () => {
  const f = fixture();
  for (const address of ['', 'unknown', '999.1.1.1', '2001:invalid::1']) {
    const result = await f.call('create', { answers }, { 'CF-Connecting-IP': address });
    assert.equal(result.status, 503);
  }
  assert.equal(f.row(), undefined); assert.equal(f.state.creates, 0); assert.equal(f.state.notifications.length, 0);
});
test('request limit applies to invalid submissions and resets in the next minute', async t => {
  const f = fixture();
  let now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  for (let index = 1; index <= 31; index++) {
    const result = await f.call('create', { accessToken: rotatingToken(index), answers: {} });
    assert.equal(result.status, index <= 30 ? 400 : 429);
  }
  now += 60000;
  assert.equal((await f.call('create', { answers: {} })).status, 400);
  assert.equal(f.state.creates, 0);
});
test('new-order limit resets in the next hour', async t => {
  const f = fixture(); f.state.lostCreate = true;
  let now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  for (let index = 1; index <= 5; index++) {
    await f.call('create', { accessToken: rotatingToken(index), answers: newAnswers(index) });
  }
  assert.equal((await f.call('create', { accessToken: rotatingToken(6), answers: newAnswers(6) })).status, 429);
  now += 3600000;
  assert.equal((await f.call('create', { accessToken: rotatingToken(6), answers: newAnswers(6) })).status, 503);
  assert.equal(f.state.creates, 6);
});
test('existing order retries, status, and payment verification survive exhausted new-order limits', async () => {
  const f = fixture(); await f.create();
  f.sql.prepare("UPDATE payment_rate_limits SET count = 100 WHERE key LIKE 'new:%'").run();
  assert.equal((await f.create()).status, 200);
  assert.equal((await f.call('create', { accessToken: rotatingToken(1), answers: newAnswers(1) })).status, 429);
  assert.equal((await f.call('status', { orderId: f.row().id })).body.status, 'pending');
  f.capture(); assert.equal((await f.verify()).status, 200);
  assert.equal(f.state.creates, 1);
});
test('D1 limiter failures fail closed before creating records or contacting providers', async () => {
  const f = fixture();
  f.env.DB.prepare = () => { throw new Error('Database unavailable'); };
  assert.equal((await f.create()).status, 503);
  assert.equal(f.row(), undefined); assert.equal(f.state.creates, 0); assert.equal(f.state.notifications.length, 0);
});

test('verification dispatches paid notification without a webhook', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal((await f.verify()).status, 200);
  const notification = f.state.notifications.find(item => item.payment_status === 'paid');
  assert.equal(notification.notification_id, 'paid:' + f.row().id);
  assert.equal(notification.razorpay_payment_id, 'pay_fixture');
  assert.equal(f.row().formspree_paid_status, 'sent');
  await f.verify();
  assert.equal(f.state.notifications.filter(item => item.payment_status === 'paid').length, 1);
});
test('customer status and create retries recover pending paid notifications', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true;
  assert.equal((await f.verify()).status, 200);
  assert.equal(f.row().formspree_paid_status, 'pending');
  f.state.formFailure = false;
  assert.equal((await f.call('status', { orderId: f.row().id })).body.status, 'paid');
  assert.equal(f.row().formspree_paid_status, 'sent');
  const attempts = f.state.notifications.length;
  assert.equal((await f.create()).body.status, 'paid');
  assert.equal(f.state.notifications.length, attempts);
});
test('scheduled recovery delivers after webhook retry exhaustion without a returning customer', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true;
  assert.equal(await f.webhook(), 502);
  assert.equal(f.row().status, 'paid'); assert.equal(f.row().formspree_paid_status, 'pending');
  const paidAt = f.row().paid_at;
  f.state.formFailure = false;
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 1, failed: 0 });
  assert.equal(f.row().formspree_paid_status, 'sent');
  assert.equal(f.row().paid_at, paidAt); assert.equal(f.row().outstanding_balance, 12450);
  const attempts = f.state.notifications.length;
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 0, failed: 0 });
  assert.equal(f.state.notifications.length, attempts);
});
test('recovery retains failed notifications for later attempts with a stable notification ID', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true;
  await f.verify();
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 1, failed: 1 });
  assert.equal(f.row().formspree_paid_status, 'pending'); assert.equal(f.row().formspree_paid_lease_token, null);
  f.state.formFailure = false;
  await recoverPaidNotifications(f.env);
  const attempts = f.state.notifications.filter(item => item.payment_status === 'paid');
  assert.equal(new Set(attempts.map(item => item.notification_id)).size, 1);
  assert.equal(f.row().formspree_paid_status, 'sent');
});
test('recovery skips active leases and reclaims expired claims left by crashed senders', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true; await f.verify();
  f.state.formFailure = false;
  f.sql.prepare('UPDATE orders SET formspree_paid_lease_until = ?, formspree_paid_lease_token = ?')
    .run(Date.now() + 60000, 'crashed-sender');
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 0, failed: 0 });
  f.sql.prepare('UPDATE orders SET formspree_paid_lease_until = ?').run(Date.now() - 1);
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 1, failed: 0 });
  assert.equal(f.row().formspree_paid_status, 'sent'); assert.equal(f.row().formspree_paid_lease_token, null);
});
test('overlapping webhook, recovery and customer requests process one paid notification', async () => {
  const f = fixture(); await f.create(); f.capture();
  const providerFetch = globalThis.fetch;
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const claimed = new Promise(resolve => { started = resolve; });
  globalThis.fetch = async (url, init) => {
    if (url === 'https://formspree.io/f/mljbqbjn' && JSON.parse(init.body).payment_status === 'paid') {
      started(); await gate;
    }
    return providerFetch(url, init);
  };
  const webhook = f.webhook();
  await claimed;
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 0, failed: 0 });
  assert.equal((await f.verify()).status, 200);
  assert.equal((await f.call('status', { orderId: f.row().id })).body.status, 'paid');
  assert.equal(await f.webhook('order.paid'), 200);
  release(); assert.equal(await webhook, 200);
  assert.equal(f.state.notifications.filter(item => item.payment_status === 'paid').length, 1);
});
test('a stale sender cannot acknowledge or release a newer delivery claim', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true; await f.verify();
  f.state.formFailure = false;
  const providerFetch = globalThis.fetch;
  const releases = [], starts = [];
  const gates = Array.from({ length: 2 }, (_, index) => new Promise(resolve => { releases[index] = resolve; }));
  const started = Array.from({ length: 2 }, (_, index) => new Promise(resolve => { starts[index] = resolve; }));
  let sends = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://formspree.io/f/mljbqbjn') {
      const index = sends++;
      starts[index](); await gates[index];
    }
    return providerFetch(url, init);
  };
  const old = recoverPaidNotifications(f.env); await started[0];
  f.sql.prepare('UPDATE orders SET formspree_paid_lease_until = 0').run();
  const current = recoverPaidNotifications(f.env); await started[1];
  const token = f.row().formspree_paid_lease_token;
  const until = f.row().formspree_paid_lease_until;
  releases[0](); await old;
  assert.equal(f.row().formspree_paid_status, 'pending');
  assert.equal(f.row().formspree_paid_lease_token, token);
  assert.equal(f.row().formspree_paid_lease_until, until);
  releases[1](); await current;
  assert.equal(f.row().formspree_paid_status, 'sent');
});
test('recovery processes bounded batches fairly and ignores unpaid orders', async () => {
  const f = fixture(); await f.create();
  for (let index = 1; index <= 25; index++) {
    f.sql.prepare("INSERT INTO orders (id, access_hash, intake_json, intake_email, status, outstanding_balance, created_at, paid_at) VALUES (?, ?, ?, ?, 'paid', 12450, ?, ?)")
      .run('CS-recovery' + index, 'hash' + index, JSON.stringify(answers), answers.email, index, index);
  }
  const queries = f.databaseQueries;
  const notifications = f.state.notifications.length;
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 10, failed: 0 });
  const subrequests = f.databaseQueries - queries + f.state.notifications.length - notifications;
  assert.ok(subrequests <= 50, 'Recovery must fit the Free-plan D1/subrequest budget');
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 10, failed: 0 });
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 5, failed: 0 });
  assert.equal(f.state.notifications.filter(item => item.payment_status === 'paid').length, 25);
  assert.equal(f.row().formspree_paid_status, 'pending');
});
test('payment response uses waitUntil so notification outages cannot block confirmation', async () => {
  const f = fixture(); await f.create(); f.capture(); f.state.formFailure = true; await f.verify();
  f.state.formFailure = false;
  const tasks = [];
  const response = await onRequest({ env: f.env, waitUntil(work) { tasks.push(work); },
    request: new Request('https://ctrlseq.com/api/payments/status', {
      method: 'POST', headers: { Origin: 'https://ctrlseq.com', 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: token, orderId: f.row().id }),
    }) });
  assert.equal((await response.json()).status, 'paid');
  await Promise.all(tasks);
  assert.equal(tasks.length, 1); assert.equal(f.row().formspree_paid_status, 'sent');
});

test('Cloudflare Pseudo IPv4 preserves IPv6 network quotas', async () => {
  const f = fixture(); f.state.lostCreate = true;
  for (let index = 1; index <= 6; index++) {
    const result = await f.call('create', { accessToken: rotatingToken(index), answers: newAnswers(index) },
      { 'CF-Connecting-IP': '240.1.0.' + index, 'CF-Connecting-IPv6': '2001:db8:beef:1::' + index });
    assert.equal(result.status, index <= 5 ? 503 : 429);
  }
});
test('failed old notifications do not starve newer pending rows', async () => {
  const f = fixture(); await f.create(); f.state.formFailure = true;
  for (let index = 1; index <= 25; index++) {
    f.sql.prepare("INSERT INTO orders (id, access_hash, intake_json, intake_email, status, outstanding_balance, created_at, paid_at) VALUES (?, ?, ?, ?, 'paid', 12450, ?, ?)")
      .run('CS-backlog' + index, 'hash' + index, JSON.stringify(answers), answers.email, index, index);
  }
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 10, failed: 10 });
  f.state.formFailure = false;
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 10, failed: 0 });
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 10, failed: 0 });
  for (let index = 21; index <= 25; index++) {
    assert.equal(f.sql.prepare('SELECT formspree_paid_status FROM orders WHERE id = ?').get('CS-backlog' + index).formspree_paid_status, 'sent');
  }
  assert.deepEqual(await recoverPaidNotifications(f.env), { examined: 5, failed: 0 });
});
