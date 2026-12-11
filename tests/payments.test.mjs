import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import ts from 'typescript';

const source = readFileSync(new URL('../functions/api/payments/[[path]].ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { onRequest, recoverPaidNotifications } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const clientCompiled = ts.transpileModule(readFileSync(new URL('../src/payments.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { paymentRequest } = await import('data:text/javascript;base64,' + Buffer.from(clientCompiled).toString('base64'));
const migration = readFileSync(new URL('../migrations/0001_orders.sql', import.meta.url), 'utf8');
const nativeFetch = globalThis.fetch;
const token = 'a'.repeat(64);
const answers = { landing_page_url: 'https://example.com', ideal_buyer: 'Consultants', conversion_action: 'Book a call', email: 'intake@example.com' };
// A fake PayPal verification service, never a replacement for PayPal's real verification API.
const sign = data => createHmac('sha256', 'fixture-webhook').update(JSON.stringify(data)).digest('hex');
const orderId = 'PAYPALORDER0000001';
const captureId = 'PAYPALCAPTURE00001';
const merchantId = 'FESCZ97LPB4QE';
function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(migration);
  sql.exec(readFileSync(new URL('../migrations/0002_abuse_and_notification_recovery.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0003_paypal_checkout.sql', import.meta.url), 'utf8'));
  let databaseQueries = 0;
  const DB = { prepare(query) {
    databaseQueries++;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      executeBatch() { return {results:sql.prepare(query).all(...values)}; },
      async first() { return sql.prepare(query).get(...values) || null; },
      async all() { return { results: sql.prepare(query).all(...values) }; },
      async run() { return { meta: { changes: Number(sql.prepare(query).run(...values).changes) } }; },
    };
  }, async batch(statements) {
    sql.exec('BEGIN IMMEDIATE');
    try { const results=statements.map(stmt=>stmt.executeBatch()); sql.exec('COMMIT'); return results; }
    catch(error) {sql.exec('ROLLBACK'); throw error;}
  } };
  const env = { DB, PAYPAL_CLIENT_ID: 'fixture-client-' + crypto.randomUUID(), PAYPAL_CLIENT_SECRET: 'fixture-secret',
    PAYPAL_WEBHOOK_ID: 'fixture-webhook-id', PAYPAL_MERCHANT_ID: merchantId };
  let remote, payment;
  const orders = new Map(), createKeys = new Map(), captureKeys = new Set();
  const state = { creates: 0, createPosts: 0, createRequests: [], capturePosts: 0, captures: 0, notifications: [], lostCreate: false, formFailure: false, verificationCalls: 0, apiCalls: [] };
  globalThis.fetch = async (url, init = {}) => {
    if (url === 'https://formspree.io/f/mljbqbjn') {
      state.notifications.push(JSON.parse(init.body));
      return Response.json({}, { status: state.formFailure ? 500 : 200 });
    }
    assert.match(url, /^https:\/\/api-m\.sandbox\.paypal\.com\//, 'Only Sandbox API calls allowed');
    state.apiCalls.push(url);
    if (url.endsWith('/v1/oauth2/token')) {
      assert.equal(init.headers.Authorization, 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_CLIENT_SECRET));
      assert.equal(init.body, 'grant_type=client_credentials');
      return Response.json({ access_token: 'fixture-access', ...(state.expiresIn ? {expires_in:state.expiresIn} : {}) }, {status: state.badCredentials ? 401 : 200});
    }
    assert.equal(init.headers.Authorization, 'Bearer fixture-access');
    if (url.endsWith('/v1/notifications/verify-webhook-signature')) {
      state.verificationCalls++;
      const data = JSON.parse(init.body);
      assert.equal(data.webhook_id, env.PAYPAL_WEBHOOK_ID);
      return Response.json({ verification_status: data.transmission_sig === sign(data.webhook_event) ? 'SUCCESS' : 'FAILURE' });
    }
    if (url.endsWith('/v2/checkout/orders') && init.method === 'POST') {
      state.createPosts++;
      const key = init.headers['PayPal-Request-Id'];
      state.createRequests.push({key, body:init.body});
      assert.ok(key.startsWith('C-CS-'));
      if (createKeys.has(key)) return Response.json(createKeys.get(key));
      state.creates++;
      const id = state.creates === 1 ? orderId : 'PAYPALORDER' + String(state.creates).padStart(7, '0');
      remote = { ...JSON.parse(init.body), id, status: 'PAYER_ACTION_REQUIRED',
        links: [{ rel: 'payer-action', method: 'GET', href: 'https://www.sandbox.paypal.com/checkoutnow?token=' + id }] };
      createKeys.set(key, remote); orders.set(id, remote);
      if (state.lostCreate) throw new Error('Connection lost after provider created the order');
      return Response.json(remote);
    }
    if (url.endsWith('/v2/payments/captures/' + captureId)) return Response.json(payment);
    const pathId = url.split('/v2/checkout/orders/')[1]?.split('/')[0];
    if (pathId && orders.has(pathId)) {
      const current = orders.get(pathId);
      if (url.endsWith('/capture') && init.method === 'POST') {
        state.capturePosts++;
        assert.equal(init.body, '{}');
        const key = init.headers['PayPal-Request-Id'];
        assert.ok(key.startsWith('P-CS-'));
        if (!captureKeys.has(key)) { captureKeys.add(key); state.captures++; capture(); }
        if (state.lostCapture) throw new Error('Capture reply lost');
      }
      return Response.json(current);
    }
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
    remote.status = 'COMPLETED';
    remote.payment_source = { paypal: { email_address: 'payment@example.com', account_id: 'BUYER00000001' } };
    payment = { id: captureId, amount: { currency_code: 'USD', value: '124.50' }, status: 'COMPLETED', final_capture: true,
      payee: { merchant_id: merchantId }, supplementary_data: { related_ids: { order_id: remote.id } }, ...changes };
    remote.purchase_units[0].payments = { captures: [{...payment}] };
  };
  const verify = (changes = {}) => call('capture', { orderId: row().id, paypalOrderId: orderId, ...changes });
  const webhook = async (event_type = 'PAYMENT.CAPTURE.COMPLETED', signature, mutate) => {
    const event = { id: 'WH-FIXTURE', event_type, resource: event_type === 'CHECKOUT.ORDER.APPROVED' ? { id: remote.id } :
      { id: captureId, supplementary_data: { related_ids: { order_id: remote.id } } } };
    const sig = signature ?? sign(event);
    if (mutate) mutate(event);
    const response = await onRequest({ env, request: new Request('https://ctrlseq.com/api/payments/paypal/webhook', {
      method: 'POST', headers: { 'paypal-auth-algo': 'SHA256withRSA',
        'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-fixture',
        'paypal-transmission-id': 'fixture-transmission', 'paypal-transmission-time': new Date().toISOString(),
        'paypal-transmission-sig': sig }, body: JSON.stringify(event),
    }) });
    return response.status;
  };
  return { env, state, call, create, capture, verify, webhook, row, sql, get remote() { return remote; },
    get payment() { return payment; }, get databaseQueries() { return databaseQueries; } };
}
test.afterEach(() => { globalThis.fetch = nativeFetch; });

test('stores intake and shared invoice ID before creating exact Sandbox USD deposit', async () => {
  const f = fixture(); const result = await f.create();
  assert.equal(result.status, 200); assert.equal(result.body.amount, 12450); assert.equal(result.body.currency, 'USD');
  assert.equal(f.state.notifications[0].ctrlseq_order_id, f.row().id);
  const unit = f.remote.purchase_units[0];
  assert.equal(unit.invoice_id, f.row().id); assert.equal(unit.custom_id, f.row().id); assert.equal(unit.reference_id, f.row().id);
  assert.equal(unit.payee.merchant_id, merchantId); assert.deepEqual(unit.amount, { currency_code: 'USD', value: '124.50' });
  assert.equal(f.row().outstanding_balance, 24900); assert.equal(f.row().paypal_environment, 'sandbox');
  assert.notEqual(f.row().access_hash, token); assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.body.intake_email, undefined); assert.equal(result.body.keyId, undefined);
  assert.equal(result.body.approvalUrl, 'https://www.sandbox.paypal.com/checkoutnow?token=' + orderId);
});
test('concurrent and repeated create requests create one order and one notification', async () => {
  const f = fixture(); await Promise.all([f.create(), f.create(), f.create()]);
  assert.equal((await f.create()).status, 200); assert.equal(f.state.creates, 1); assert.equal(f.state.notifications.length, 1);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM orders').get().n, 1);
});
test('hosted checkout requests the supported guest landing page without collecting card data or changing payment terms',async()=>{
  const f=fixture(); assert.equal((await f.create()).status,200);
  assert.deepEqual(f.remote.payment_source,{paypal:{experience_context:{
    brand_name:'CTRLSEQ',shipping_preference:'NO_SHIPPING',landing_page:'GUEST_CHECKOUT',user_action:'PAY_NOW',
    return_url:'https://ctrlseq.com/intake?paypal=return',cancel_url:'https://ctrlseq.com/intake?paypal=cancel',
  }}});
  assert.equal(f.remote.intent,'CAPTURE');
  assert.deepEqual(f.remote.purchase_units[0].amount,{currency_code:'USD',value:'124.50'});
  assert.equal(f.row().total,24900); assert.equal(f.row().paid_at,null);
  assert.equal(f.state.apiCalls.filter(url=>url.includes('/v2/checkout/orders/')).length,0);
});
test('guest capture can omit a PayPal account ID and still requires canonical verification and one notification',async()=>{
  const f=fixture(); await f.create(); f.capture();
  f.remote.payment_source={paypal:{email_address:'guest@example.com'}};
  assert.equal((await f.verify()).body.status,'paid');
  assert.equal(f.row().paypal_payer_id,null);
  assert.equal(f.row().payment_email,'guest@example.com');
  assert.equal(f.row().intake_email,'intake@example.com');
  assert.equal(f.row().paypal_capture_id,captureId);
  assert.equal(f.row().outstanding_balance,12450);
  const paidAt=f.row().paid_at;
  assert.equal(await f.webhook(),200); assert.equal((await f.verify()).body.status,'paid');
  assert.equal(f.row().paid_at,paidAt);
  assert.equal(f.state.notifications.filter(n=>n.payment_status==='paid').length,1);
});
test('guest checkout preference never substitutes for a completed capture',async()=>{
  const f=fixture(); await f.create();
  assert.equal((await f.verify()).body.status,'pending'); assert.equal(f.row().paid_at,null);
  f.capture({status:'PENDING'}); f.remote.payment_source={paypal:{email_address:'guest@example.com'}};
  assert.equal((await f.verify()).status,409); assert.equal(f.row().paid_at,null);
  assert.equal(f.state.notifications.filter(n=>n.payment_status==='paid').length,0);
});
test('an existing hosted order without a guest preference is reused instead of replaced',async()=>{
  const f=fixture(); await f.create();
  delete f.remote.payment_source.paypal.experience_context.landing_page;
  const stored={...f.row()};
  const result=await f.create();
  assert.equal(result.status,200); assert.equal(result.body.paypalOrderId,stored.paypal_order_id);
  assert.equal(f.state.createPosts,1); assert.equal(f.state.creates,1);
  assert.deepEqual({...f.row()},stored);
});
test('different payment email is matched by order and only reduces balance once', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal((await f.verify()).status, 200); const paidAt = f.row().paid_at;
  assert.equal((await f.verify()).status, 200); assert.equal(f.row().paid_at, paidAt); assert.equal(f.row().outstanding_balance, 12450);
  assert.equal(f.row().intake_email, 'intake@example.com'); assert.equal(f.row().payment_email, 'payment@example.com');
  assert.equal(f.row().paypal_capture_id, captureId);
});
test('substituted provider order ID and unknown capability are rejected', async () => {
  const f = fixture(); await f.create(); f.capture();
  assert.equal((await f.verify({paypalOrderId:'OTHERORDER0000001'})).status, 409);
  assert.equal((await f.verify({accessToken:'b'.repeat(64)})).status, 404); assert.equal(f.row().status, 'ready');
});
for (const [name, changes] of [
  ['incorrect amount', {amount:{currency_code:'USD',value:'124.49'}}], ['incorrect currency', {amount:{currency_code:'INR',value:'124.50'}}],
  ['wrong order ownership', {supplementary_data:{related_ids:{order_id:'OTHERORDER0000001'}}}],
  ['failed capture', {status:'FAILED'}], ['pending capture', {status:'PENDING'}],
  ['wrong merchant', {payee:{merchant_id:'OTHER00000001'}}], ['partial capture', {final_capture:false}],
]) test(name + ' never marks paid', async () => {
  const f = fixture(); await f.create(); f.capture(changes);
  assert.equal((await f.verify()).status, 409); assert.equal(f.row().status, 'ready');
});
test('cancelled or interrupted checkout reuses the order and discovers completed capture', async () => {
  const f = fixture(); await f.create(); assert.equal((await f.call('status',{orderId:f.row().id})).body.status,'pending');
  await f.create(); assert.equal(f.state.creates,1); f.capture();
  assert.equal((await f.call('status',{orderId:f.row().id})).body.status,'paid');
  assert.equal((await f.create()).body.status,'paid'); assert.equal(f.state.creates,1);
});
test('approval triggers server capture with stable key and recovers a lost capture reply', async () => {
  const f = fixture(); await f.create(); f.remote.status='APPROVED'; f.state.lostCapture=true;
  assert.equal((await f.verify()).body.status,'paid'); assert.equal(f.state.captures,1);
  await f.verify(); assert.equal(f.state.capturePosts,1);
});
test('duplicate and reordered approved/completed webhooks are idempotent', async () => {
  const f=fixture(); await f.create(); f.remote.status='APPROVED';
  assert.equal(await f.webhook('CHECKOUT.ORDER.APPROVED'),200); const paidAt=f.row().paid_at;
  assert.equal(await f.webhook(),200); assert.equal(await f.webhook(),200);
  assert.equal(f.row().paid_at,paidAt); assert.equal(f.state.captures,1);
  assert.equal(f.state.notifications.filter(n=>n.payment_status==='paid').length,1);
});
test('webhooks use authenticated PayPal verification and reject changed event content', async () => {
  const f=fixture(); await f.create(); f.capture();
  assert.equal(await f.webhook(undefined,'invalid'),401);
  assert.equal(await f.webhook(undefined,undefined,event=>{event.resource.id='OTHER00000001';}),401);
  assert.equal(f.state.verificationCalls,2); assert.equal(f.row().status,'ready');
});
test('webhook checks canonical amount, merchant and invoice', async () => {
  const f=fixture(); await f.create(); f.capture({amount:{currency_code:'USD',value:'0.01'}});
  assert.equal(await f.webhook(),409); f.capture(); f.remote.purchase_units[0].invoice_id='CS-other';
  assert.equal(await f.webhook(),409); assert.equal(f.row().status,'ready');
});
test('unknown token, wrong origin, and public reads cannot expose records', async () => {
  const f=fixture(); await f.create();
  assert.equal((await f.call('status',{orderId:f.row().id,accessToken:'b'.repeat(64)})).status,404);
  assert.equal((await f.call('status',{orderId:f.row().id},{Origin:'https://evil.example'})).status,403);
  assert.equal((await onRequest({env:f.env,request:new Request('https://ctrlseq.com/api/payments/status')})).status,405);
});
test('invalid fields cannot create an order and saved answers cannot be replaced', async () => {
  const f=fixture(); assert.equal((await f.call('create',{answers:{...answers,email:'invalid'}})).status,400); assert.equal(f.row(),undefined);
  await f.create(); assert.equal((await f.call('create',{answers:{...answers,email:'other@example.com'}})).status,409);
});
test('lost creation response retries the same provider request ID without another order', async () => {
  const f=fixture(); f.state.lostCreate=true; assert.equal((await f.create()).status,503);
  assert.equal((await f.create()).status,200); assert.equal(f.state.createPosts,2); assert.equal(f.state.creates,1);
  assert.deepEqual(f.state.createRequests[0],f.state.createRequests[1]);
  assert.equal(JSON.parse(f.state.createRequests[1].body).payment_source.paypal.experience_context.landing_page,'GUEST_CHECKOUT');
});
test('Formspree outage retains answers and blocks checkout until intake notification succeeds', async () => {
  const f=fixture(); f.state.formFailure=true; assert.equal((await f.create()).status,502); assert.ok(f.row().intake_json); assert.equal(f.state.creates,1);
  assert.equal(f.row().formspree_status,'pending'); assert.equal(f.row().paypal_order_id,orderId); assert.equal(f.row().status,'ready');
  f.state.formFailure=false; assert.equal((await f.create()).status,200);
});
test('configuration fails closed and credentials are never returned; all API hosts are Sandbox', async () => {
  const f=fixture(); delete f.env.PAYPAL_WEBHOOK_ID; assert.equal((await f.create()).status,503); assert.equal(f.state.creates,0);
  f.env.PAYPAL_WEBHOOK_ID='fixture-webhook-id'; f.state.badCredentials=true;
  const result=await f.create(); assert.equal(result.status,502); assert.equal(JSON.stringify(result.body).includes('fixture-secret'),false);
});
test('ambiguous creation outside idempotency retention stays locked', async () => {
  const f=fixture(); f.state.lostCreate=true; await f.create();
  f.sql.prepare('UPDATE orders SET paypal_create_attempted_at = ?').run(Date.now()-5*3600000);
  assert.equal((await f.create()).status,409); assert.equal(f.state.createPosts,1);
});
test('webhook recovers association after lost creation reply using canonical ownership', async () => {
  const f=fixture(); f.state.lostCreate=true; await f.create(); f.capture();
  assert.equal(await f.webhook(),200); assert.equal(f.row().status,'paid');
});
test('failed paid notification retries via webhook without changing payment', async () => {
  const f=fixture(); await f.create(); f.capture(); f.state.formFailure=true;
  assert.equal(await f.webhook(),502); assert.equal(f.row().status,'paid'); assert.equal(f.row().formspree_paid_status,'pending');
  f.state.formFailure=false; assert.equal(await f.webhook(),200); assert.equal(f.row().formspree_paid_status,'sent');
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
  assert.equal(notification.paypal_capture_id, captureId);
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
  assert.equal(await f.webhook('CHECKOUT.ORDER.APPROVED'), 200);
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

for (const [name, mutate] of [
  ['order intent',r=>{r.intent='AUTHORIZE';}],
  ['purchase unit count',r=>{r.purchase_units.push({...r.purchase_units[0]});}],
  ['order amount',r=>{r.purchase_units[0].amount.value='1.00';}],
  ['order currency',r=>{r.purchase_units[0].amount.currency_code='EUR';}],
  ['order merchant',r=>{r.purchase_units[0].payee.merchant_id='OTHER00000001';}],
  ['order reference',r=>{r.purchase_units[0].reference_id='CS-other';}],
  ['order custom ID',r=>{r.purchase_units[0].custom_id='CS-other';}],
]) test('canonical '+name+' is verified before accepting capture',async()=>{
  const f=fixture(); await f.create(); f.capture(); mutate(f.remote);
  assert.equal((await f.verify()).status,409); assert.equal(f.row().status,'ready');
});
test('capture detail is independently verified rather than trusting the embedded capture',async()=>{
  const f=fixture(); await f.create(); f.capture(); f.payment.payee.merchant_id='OTHER00000001';
  assert.equal((await f.verify()).status,409); assert.equal(f.row().status,'ready');
});
test('multiple or mismatched webhook captures cannot confirm payment',async()=>{
  const f=fixture(); await f.create(); f.capture();
  f.remote.purchase_units[0].payments.captures.push({...f.remote.purchase_units[0].payments.captures[0]});
  assert.equal((await f.verify()).status,409);
  f.capture();
  const before=globalThis.fetch;
  globalThis.fetch=(url,init)=>{
    if(url.endsWith('/verify-webhook-signature')) return Response.json({verification_status:'SUCCESS'});
    return before(url,init);
  };
  assert.equal(await f.webhook(undefined,undefined,e=>{e.resource.id='OTHER00000001';}),409);
  assert.equal(f.row().status,'ready');
});
test('capture retention deadline blocks new POST but still recovers a completed capture',async()=>{
  const f=fixture(); await f.create(); f.remote.status='APPROVED';
  f.sql.prepare('UPDATE orders SET paypal_capture_attempted_at = ?').run(Date.now()-5*3600000);
  assert.equal((await f.verify()).status,409); assert.equal(f.state.capturePosts,0);
  f.capture(); assert.equal((await f.verify()).body.status,'paid');
});
test('pending capture is never charged again',async()=>{
  const f=fixture(); await f.create(); f.capture({status:'PENDING'}); f.remote.status='APPROVED';
  assert.equal((await f.verify()).body.status,'pending');
  assert.equal((await f.verify()).body.status,'pending'); assert.equal(f.state.capturePosts,0);
});
test('active capture leases block duplicate POST and expired leases are reclaimed',async()=>{
  const f=fixture(); await f.create(); f.remote.status='APPROVED';
  f.sql.prepare('UPDATE orders SET paypal_capture_lease_until = ?, paypal_capture_lease_token = ?').run(Date.now()+60000,'crashed');
  assert.equal((await f.verify()).status,409); assert.equal(f.state.capturePosts,0);
  f.sql.prepare('UPDATE orders SET paypal_capture_lease_until = 0').run();
  assert.equal((await f.verify()).body.status,'paid'); assert.equal(f.state.captures,1);
  assert.equal(f.row().paypal_capture_lease_token,null);
});
test('concurrent approval webhook and authenticated capture do not duplicate charges or confirmations',async()=>{
  const f=fixture(); await f.create(); f.remote.status='APPROVED';
  await Promise.all([f.verify(),f.verify(),f.webhook('CHECKOUT.ORDER.APPROVED')]);
  assert.equal((await f.verify()).body.status,'paid'); assert.equal(f.state.captures,1);
  assert.equal(f.state.notifications.filter(n=>n.payment_status==='paid').length,1);
});
test('missing webhook headers and non-Sandbox cert URLs reject before OAuth or database side effects',async()=>{
  const f=fixture();
  for(const cert of ['', 'https://api.paypal.com/v1/notifications/certs/X','https://evil.example/v1/notifications/certs/X']) {
    const result=await f.call('paypal/webhook',{}, {'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':cert,
      'paypal-transmission-id':'X','paypal-transmission-sig':'X','paypal-transmission-time':new Date().toISOString()});
    assert.equal(result.status,401);
  }
  assert.equal(f.state.apiCalls.length,0); assert.equal(f.row(),undefined);
});
test('unsafe or mismatched persisted approval destinations cannot redirect customers',async()=>{
  const f=fixture(); await f.create();
  for(const url of ['https://www.paypal.com/checkoutnow?token='+orderId,
    'https://evil.example/checkoutnow?token='+orderId, 'https://www.sandbox.paypal.com/checkoutnow?token=OTHER00000001']) {
    f.sql.prepare('UPDATE orders SET paypal_approval_url = ?').run(url);
    assert.equal((await f.create()).status,409);
  }
});
test('migration preserves historical Razorpay records and prevents automatic cross-provider replacement',async()=>{
  const f=fixture(); await f.create();
  f.sql.prepare("UPDATE orders SET payment_provider='razorpay', paypal_order_id=NULL, paypal_environment=NULL, razorpay_order_id='order_historical'").run();
  assert.equal((await f.create()).status,409); assert.equal(f.state.creates,1);
  f.sql.prepare("UPDATE orders SET status='paid', razorpay_payment_id='pay_historical', outstanding_balance=12450, paid_at=12345").run();
  assert.equal((await f.call('status',{orderId:f.row().id})).body.status,'paid');
  assert.equal(f.row().razorpay_payment_id,'pay_historical'); assert.equal(f.row().paid_at,12345);
  const db=new DatabaseSync(':memory:'); db.exec(migration);
  db.exec(readFileSync(new URL('../migrations/0002_abuse_and_notification_recovery.sql',import.meta.url),'utf8'));
  db.prepare("INSERT INTO orders(id,access_hash,intake_json,intake_email,razorpay_order_id,razorpay_payment_id,status,created_at,paid_at) VALUES (?,?,?,?,?,?,'paid',?,?)")
    .run('CS-old','hash',JSON.stringify(answers),answers.email,'order_old','pay_old',123,456);
  const before=db.prepare('SELECT * FROM orders').get();
  db.exec(readFileSync(new URL('../migrations/0003_paypal_checkout.sql',import.meta.url),'utf8'));
  const after=db.prepare('SELECT * FROM orders').get();
  for(const key of Object.keys(before)) assert.equal(after[key],before[key]);
  assert.equal(after.payment_provider,'razorpay'); db.close();
});
test('Razorpay checkout and webhook routes are retired without requiring or removing historical credentials',async()=>{
  const f=fixture(); assert.equal((await f.call('webhook')).status,410); assert.equal((await f.call('verify')).status,410);
  assert.equal(f.state.apiCalls.length,0);
});

const historicalId = 'CS-5d866eea0aa04a56ac8dbdf8ee2a7ced';
const successorId = 'CS-PP-5d866eea0aa04a56ac8dbdf8ee2a7ced';
const historicalProviderId = 'order_U7XgAJxk9vcSJJ';
async function seedHistorical(f, reviewed = true, changes = {}) {
  const intake = JSON.stringify({landing_page_url:answers.landing_page_url,ideal_buyer:answers.ideal_buyer,
    conversion_action:answers.conversion_action,cost_of_waiting:'',buyer_objections:'',restrictions:'',email:answers.email});
  const accessHash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  f.sql.prepare(`INSERT INTO orders (id, access_hash, intake_json, intake_email, created_at,
    status, razorpay_order_id, formspree_status) VALUES (?, ?, ?, ?, ?, 'ready', ?, 'sent')`)
    .run(historicalId,accessHash,intake,answers.email,1796293984040,historicalProviderId);
  if (reviewed) f.env.PAYPAL_RECONCILED_LEGACY_ORDER = historicalId + ':' + historicalProviderId;
  for (const [name,value] of Object.entries(changes)) f.sql.prepare('UPDATE orders SET '+name+' = ?').run(value);
  return {...f.row()};
}
const successor = f => f.sql.prepare('SELECT * FROM orders WHERE id = ?').get(successorId);
const captureSuccessor = f => f.call('capture',{orderId:successorId,paypalOrderId:orderId});

test('reviewed failed-only Sandbox handoff preserves every historical field and the saved intake',async()=>{
  const f=fixture(); const original=await seedHistorical(f);
  const result=await f.call('create',{answers,orderId:historicalId});
  assert.equal(result.status,200); assert.equal(result.body.orderId,successorId);
  assert.deepEqual({...f.row()},original);
  assert.equal(successor(f).payment_provider,'paypal'); assert.equal(successor(f).paypal_environment,'sandbox');
  assert.equal(successor(f).intake_json,original.intake_json); assert.equal(successor(f).intake_email,original.intake_email);
  assert.notEqual(successor(f).access_hash,original.access_hash);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM orders').get().n,2);
  assert.equal(f.state.creates,1);
  assert.equal(f.state.notifications[0].ctrlseq_order_id,successorId);
  assert.equal(f.state.notifications[0].previous_ctrlseq_order_id,historicalId);
  assert.equal(f.remote.purchase_units[0].invoice_id,successorId);
  assert.equal((await f.create()).status,200); assert.equal(f.state.creates,1);
});
test('unreviewed or mismatched operator approval cannot release a historical order',async()=>{
  const f=fixture(); const original=await seedHistorical(f,false);
  for (const approved of [undefined,'',historicalId+':order_other','CS-other:'+historicalProviderId]) {
    f.env.PAYPAL_RECONCILED_LEGACY_ORDER=approved;
    assert.equal((await f.call('create',{answers,reconciled:true,releaseLegacy:true})).status,409);
    assert.equal(successor(f),undefined); assert.deepEqual({...f.row()},original);
  }
  assert.equal(f.state.apiCalls.length,0); assert.equal(f.state.notifications.length,0);
});
for (const [name,changes] of [
  ['ambiguous create',{status:'creating'}], ['missing provider order',{razorpay_order_id:null}],
  ['provider payment ID',{razorpay_payment_id:'pay_existing'}], ['payment timestamp',{paid_at:123}],
  ['payment email',{payment_email:'other@example.com'}], ['paid notification',{formspree_paid_status:'sent'}],
  ['changed outstanding balance',{outstanding_balance:12450}],
  ['PayPal create attempt',{paypal_create_attempted_at:123}], ['PayPal capture attempt',{paypal_capture_attempted_at:123}],
  ['existing PayPal order',{paypal_order_id:orderId}], ['existing PayPal capture',{paypal_capture_id:captureId}],
  ['existing PayPal merchant',{paypal_merchant_id:merchantId}],
]) test('a reviewed handoff still rejects '+name,async()=>{
  const f=fixture(); const original=await seedHistorical(f,true,changes);
  assert.equal((await f.create()).status,409); assert.equal(successor(f),undefined);
  assert.deepEqual({...f.row()},original); assert.equal(f.state.apiCalls.length,0);
});
test('a historical paid order returns its existing confirmation and never opens a replacement checkout',async()=>{
  const f=fixture(); const original=await seedHistorical(f,true,{status:'paid',razorpay_payment_id:'pay_existing',paid_at:123,outstanding_balance:12450,formspree_paid_status:'sent'});
  const result=await f.create(); assert.equal(result.status,200); assert.equal(result.body.status,'paid');
  assert.equal(result.body.orderId,historicalId); assert.equal(successor(f),undefined);
  assert.deepEqual({...f.row()},original); assert.equal(f.state.apiCalls.length,0);
});
test('concurrent handoffs create one successor and one provider order while enforcing normal new-order quotas',async()=>{
  const f=fixture(); const original=await seedHistorical(f);
  await Promise.all([f.create(),f.create(),f.create()]);
  assert.equal((await f.create()).status,200); assert.equal(f.state.creates,1);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM orders').get().n,2);
  assert.equal(f.state.notifications.length,1); assert.deepEqual({...f.row()},original);
  assert.ok(f.sql.prepare("SELECT count FROM payment_rate_limits WHERE key='new:global'").get().count>=1);
  f.sql.prepare("UPDATE payment_rate_limits SET count=100 WHERE key LIKE 'new:%'").run();
  assert.equal((await f.create()).status,200); assert.equal(f.state.creates,1);
});
test('a new handoff cannot bypass an exhausted global quota',async()=>{
  const f=fixture(); await seedHistorical(f);
  f.sql.prepare('INSERT INTO payment_rate_limits(key,window_start,count) VALUES (?,?,100)')
    .run('new:global',Math.floor(Date.now()/3600000)*3600000);
  assert.equal((await f.create()).status,429); assert.equal(successor(f),undefined); assert.equal(f.state.apiCalls.length,0);
});
test('lost handoff/create response recovers the same successor and provider key without changing history',async()=>{
  const f=fixture(); const original=await seedHistorical(f); f.state.lostCreate=true;
  assert.equal((await f.create()).status,503);
  assert.equal((await f.call('status',{orderId:historicalId})).body.orderId,successorId);
  assert.equal((await f.create()).status,200); assert.equal(f.state.creates,1);
  assert.equal(f.state.createPosts,2); assert.deepEqual({...f.row()},original);
});
test('the successor retains full capture verification, different-email matching and single notification semantics',async()=>{
  const f=fixture(); const original=await seedHistorical(f); await f.create();
  f.capture({payee:{merchant_id:'OTHER00000001'}});
  assert.equal((await captureSuccessor(f)).status,409); assert.notEqual(successor(f).status,'paid');
  f.capture(); assert.equal((await captureSuccessor(f)).body.status,'paid');
  const paidAt=successor(f).paid_at;
  assert.equal(await f.webhook(),200); await captureSuccessor(f);
  assert.equal(successor(f).paid_at,paidAt); assert.equal(successor(f).payment_email,'payment@example.com');
  assert.equal(successor(f).outstanding_balance,12450); assert.deepEqual({...f.row()},original);
  const notifications=f.state.notifications.filter(n=>n.payment_status==='paid');
  assert.equal(notifications.length,1); assert.equal(notifications[0].ctrlseq_order_id,successorId);
  assert.equal(notifications[0].previous_ctrlseq_order_id,historicalId);
});
test('successor status aliases require the private capability and never weaken capture ownership',async()=>{
  const f=fixture(); await seedHistorical(f); await f.create();
  assert.equal((await f.call('status',{orderId:historicalId,accessToken:'b'.repeat(64)})).status,404);
  assert.equal((await f.call('status',{orderId:'CS-other'})).status,404);
  assert.equal((await f.call('capture',{orderId:historicalId,paypalOrderId:orderId})).status,404);
  assert.equal((await f.call('capture',{orderId:successorId,paypalOrderId:'OTHERORDER0000001'})).status,409);
  f.capture();
  const result=await f.call('status',{orderId:historicalId});
  assert.equal(result.body.status,'paid'); assert.equal(result.body.orderId,successorId);
});
test('existing successor remains recoverable after the one-time operator exception is removed',async()=>{
  const f=fixture(); await seedHistorical(f); await f.create(); delete f.env.PAYPAL_RECONCILED_LEGACY_ORDER;
  assert.equal((await f.create()).body.orderId,successorId); f.capture();
  assert.equal((await captureSuccessor(f)).body.status,'paid'); assert.equal(f.state.creates,1);
});
test('new recorded legacy payment evidence blocks successor capture instead of charging again',async()=>{
  const f=fixture(); await seedHistorical(f); await f.create(); f.remote.status='APPROVED';
  f.sql.prepare('UPDATE orders SET razorpay_payment_id=? WHERE id=?').run('pay_late',historicalId);
  assert.equal((await captureSuccessor(f)).status,409); assert.equal(f.state.capturePosts,0);
  assert.notEqual(successor(f).status,'paid');
});
test('changed intake answers cannot use an approved handoff',async()=>{
  const f=fixture(); const original=await seedHistorical(f);
  assert.equal((await f.call('create',{answers:{...answers,ideal_buyer:'Changed'}})).status,409);
  assert.equal(successor(f),undefined); assert.deepEqual({...f.row()},original); assert.equal(f.state.creates,0);
});

test('status alias logic never accepts missing or null IDs for ordinary PayPal orders',async()=>{
  const f=fixture(); await f.create();
  assert.equal((await f.call('status',{})).status,404);
  assert.equal((await f.call('status',{orderId:null})).status,404);
});

test('a full authenticated create representation avoids redundant GETs but still validates every ownership field',async()=>{
  const f=fixture(); const result=await f.create(); assert.equal(result.status,200);
  assert.equal(f.state.apiCalls.filter(url=>url.includes('/v2/checkout/orders/')).length,0);
  assert.match(result.headers.get('server-timing'),/paypal_create/);
  assert.equal(result.headers.get('server-timing').includes('fixture-secret'),false);
  assert.equal(result.headers.get('server-timing').includes(f.row().id),false);
  assert.equal(f.row().status,'ready'); assert.equal(f.row().paid_at,null);
});
test('a sparse create representation falls back to one canonical read',async()=>{
  const f=fixture(); const providerFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    const response=await providerFetch(url,init);
    if(url.endsWith('/v2/checkout/orders') && init.method==='POST') return Response.json({id:orderId,status:'CREATED'});
    return response;
  };
  assert.equal((await f.create()).status,200);
  assert.equal(f.state.apiCalls.filter(url=>url.includes('/v2/checkout/orders/')).length,1);
});
test('an incorrect complete create representation is rejected without an approval redirect',async()=>{
  const f=fixture(); const providerFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    const response=await providerFetch(url,init);
    if(url.endsWith('/v2/checkout/orders') && init.method==='POST') {
      const data=await response.json(); data.purchase_units[0].payee.merchant_id='OTHER00000001'; return Response.json(data);
    }
    return response;
  };
  const result=await f.create(); assert.equal(result.status,409); assert.equal(result.body.approvalUrl,undefined);
  assert.equal(f.row().paypal_order_id,null); assert.notEqual(f.row().status,'paid');
});
test('an idempotent create replay reads current state instead of trusting a stale unapproved response',async()=>{
  const f=fixture(); f.state.lostCreate=true; assert.equal((await f.create()).status,503);
  const stale=structuredClone(f.remote); f.capture();
  const providerFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    if(url.endsWith('/v2/checkout/orders') && init.method==='POST') return Response.json(stale);
    return providerFetch(url,init);
  };
  const result=await f.create(); assert.equal(result.status,200); assert.equal(result.body.status,'paid');
  assert.equal(f.row().paypal_capture_id,captureId); assert.equal(f.state.creates,1);
});
test('Formspree and PayPal creation overlap, but redirect waits for durable intake delivery acknowledgment',async()=>{
  const f=fixture(); const providerFetch=globalThis.fetch;
  let release,started;
  const gate=new Promise(resolve=>{release=resolve;}); const notice=new Promise(resolve=>{started=resolve;});
  globalThis.fetch=async(url,init)=>{
    if(url==='https://formspree.io/f/mljbqbjn') {started();await gate;}
    return providerFetch(url,init);
  };
  let settled=false; const request=f.create().then(result=>{settled=true;return result;}); await notice;
  for(let attempt=0;attempt<100 && f.state.creates===0;attempt++) await new Promise(resolve=>setTimeout(resolve,1));
  assert.equal(f.state.creates,1); assert.equal(f.row().paypal_order_id,null);
  assert.equal(settled,false); assert.equal(f.row().formspree_status,'pending');
  release(); const result=await request; assert.equal(result.status,200); assert.equal(f.row().formspree_status,'sent');
});
test('failed parallel Formspree delivery cannot return an approval URL or lose the prepared provider order',async()=>{
  const f=fixture(); f.state.formFailure=true; const result=await f.create();
  assert.equal(result.status,502); assert.equal(result.body.approvalUrl,undefined);
  assert.equal(f.row().formspree_status,'pending'); assert.equal(f.row().paypal_order_id,orderId);
  assert.equal(f.row().paypal_create_lease_token,null);
  f.state.formFailure=false; assert.equal((await f.create()).status,200);
  assert.equal(f.state.creates,1); assert.equal(f.row().formspree_status,'sent');
});
const authCalls=f=>f.state.apiCalls.filter(url=>url.endsWith('/v1/oauth2/token')).length;
test('unexpired OAuth credentials are reused only server-side across requests',async()=>{
  const f=fixture(); f.state.expiresIn=3600; await f.create(); assert.equal(authCalls(f),1);
  const result=await f.call('status',{orderId:f.row().id}); assert.equal(result.status,200);
  assert.equal(authCalls(f),1); assert.match(result.headers.get('server-timing'),/paypal_auth_cached/);
  assert.equal(JSON.stringify(result.body).includes('fixture-access'),false);
});
test('credential rotation invalidates OAuth cache reuse',async()=>{
  const f=fixture(); f.state.expiresIn=3600; await f.create();
  f.env.PAYPAL_CLIENT_SECRET='rotated-fixture-secret';
  assert.equal((await f.call('status',{orderId:f.row().id})).status,200); assert.equal(authCalls(f),2);
});
test('expired OAuth cache entries require new authentication',async t=>{
  const f=fixture(); let now=100; t.mock.method(performance,'now',()=>now); f.state.expiresIn=61;
  await f.create(); now+=1001;
  assert.equal((await f.call('status',{orderId:f.row().id})).status,200); assert.equal(authCalls(f),2);
});
test('a provider 401 evicts the cached token without automatically retrying payment mutations',async()=>{
  const f=fixture(); f.state.expiresIn=3600; await f.create(); const providerFetch=globalThis.fetch;
  let reject=true;
  globalThis.fetch=(url,init)=>{
    if(reject && url.includes('/v2/checkout/orders/')) {reject=false; return Response.json({}, {status:401});}
    return providerFetch(url,init);
  };
  assert.equal((await f.call('status',{orderId:f.row().id})).status,502);
  assert.equal((await f.call('status',{orderId:f.row().id})).status,200); assert.equal(authCalls(f),2);
  assert.equal(f.state.capturePosts,0); assert.equal(f.state.creates,1);
});

test('a stale first-attempt snapshot cannot acquire a claim after another create attempt',async()=>{
  const f=fixture(); f.state.lostCreate=true; await f.create(); f.state.lostCreate=false;
  const prepare=f.env.DB.prepare;
  f.env.DB.prepare=query=>{
    if(query.startsWith('UPDATE orders SET paypal_create_lease_until')) {
      f.sql.prepare('UPDATE orders SET paypal_create_attempted_at=paypal_create_attempted_at+1').run();
    }
    return prepare(query);
  };
  assert.equal((await f.create()).status,409); assert.equal(f.state.creates,1);
  assert.equal(f.state.notifications.length,1);
});

test('fresh checkout uses four D1 round trips including a transactional quota/claim batch',async()=>{
  const f=fixture(); const result=await f.create();assert.equal(result.status,200);
  assert.match(result.headers.get('server-timing'),/d1;dur=[^;]+;desc="4 calls"/);
  assert.equal(f.row().status,'ready');assert.equal(f.row().formspree_status,'sent');
  assert.equal(f.row().paypal_create_lease_token,null);assert.equal(f.row().formspree_lease_token,null);
});
test('a rejected global bucket rolls back compatible network/email writes and the order insert',async()=>{
  const f=fixture();f.sql.prepare('INSERT INTO payment_rate_limits(key,window_start,count) VALUES(?,?,100)')
    .run('new:global',Math.floor(Date.now()/3600000)*3600000);
  const result=await f.create();assert.equal(result.status,429);assert.ok(Number(result.headers.get('retry-after'))>0);
  assert.equal(f.row(),undefined);assert.equal(f.state.apiCalls.length,0);assert.equal(f.state.notifications.length,0);
  assert.equal(f.sql.prepare("SELECT count(*) AS n FROM payment_rate_limits WHERE key LIKE 'new:%'").get().n,1);
});
test('a denied network cannot drain unrelated email or global quotas',async()=>{
  const f=fixture();f.state.lostCreate=true;
  for(let i=1;i<=5;i++)await f.call('create',{accessToken:rotatingToken(i),answers:newAnswers(i)});
  const before=f.sql.prepare("SELECT * FROM payment_rate_limits WHERE key LIKE 'new:%' ORDER BY key").all();
  assert.equal((await f.call('create',{accessToken:rotatingToken(6),answers:newAnswers(6)})).status,429);
  assert.deepEqual(f.sql.prepare("SELECT * FROM payment_rate_limits WHERE key LIKE 'new:%' ORDER BY key").all(),before);
});
test('a batch failure rolls back quotas and both leases before any outbound side effects',async()=>{
  const f=fixture();const batch=f.env.DB.batch;
  f.env.DB.batch=async statements=>{
    const last=statements[3];const original=last.executeBatch;
    last.executeBatch=()=>{original();throw new Error('Injected failure after insert');};
    return batch(statements);
  };
  assert.equal((await f.create()).status,503);assert.equal(f.row(),undefined);
  assert.equal(f.sql.prepare("SELECT count(*) AS n FROM payment_rate_limits WHERE key LIKE 'new:%'").get().n,0);
  assert.equal(f.state.apiCalls.length,0);assert.equal(f.state.notifications.length,0);
});
test('combined preparation finalization never acknowledges or releases newer claims',async()=>{
  const f=fixture();const providerFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{
    if(url==='https://formspree.io/f/mljbqbjn')f.sql.prepare("UPDATE orders SET paypal_create_lease_token='new-provider',formspree_lease_token='new-intake'").run();
    return providerFetch(url,init);
  };
  assert.equal((await f.create()).status,409);
  assert.equal(f.row().paypal_create_lease_token,'new-provider');assert.equal(f.row().formspree_lease_token,'new-intake');
  assert.equal(f.row().formspree_status,'pending');assert.equal(f.row().paypal_order_id,null);
});

test('HTML replacing a completed create reply retries the same order and sends one intake notification', async () => {
  const f = fixture(), providerFetch = globalThis.fetch;
  let replace = true;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('/api/payments/')) return providerFetch(url, init);
    const response = await onRequest({ env: f.env, request: new Request('https://ctrlseq.com' + url,
      { ...init, headers: { ...init.headers, Origin: 'https://ctrlseq.com', 'CF-Connecting-IP': '203.0.113.10' } }) });
    if (replace) { replace = false; return new Response('<!DOCTYPE html>', { status: 502, headers: { 'Content-Type': 'text/html' } }); }
    return response;
  };
  const session = { accessToken: token, submitted: true, answers };
  await assert.rejects(paymentRequest('create', session, { answers }), error => error.status === 503);
  const original = f.row();
  const retry = await paymentRequest('create', session, { answers });
  assert.equal(retry.orderId, original.id); assert.equal(retry.paypalOrderId, original.paypal_order_id);
  assert.equal(f.state.creates, 1); assert.equal(f.state.captures, 0); assert.equal(f.state.notifications.length, 1);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM orders').get().n, 1);
});
test('HTML replacing a verified capture reply retries without another capture or paid notification', async () => {
  const f = fixture(); await f.create();
  f.remote.status = 'APPROVED';
  const providerFetch = globalThis.fetch;
  let replace = true;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('/api/payments/')) return providerFetch(url, init);
    const response = await onRequest({ env: f.env, request: new Request('https://ctrlseq.com' + url,
      { ...init, headers: { ...init.headers, Origin: 'https://ctrlseq.com', 'CF-Connecting-IP': '203.0.113.10' } }) });
    if (replace) { replace = false; return new Response('<!DOCTYPE html>', { status: 522, headers: { 'Content-Type': 'text/html' } }); }
    return response;
  };
  const session = { accessToken: token, orderId: f.row().id, submitted: true, answers };
  await assert.rejects(paymentRequest('capture', session, { paypalOrderId: orderId }), error => error.status === 503);
  const paidAt = f.row().paid_at;
  const retry = await paymentRequest('capture', session, { paypalOrderId: orderId });
  assert.equal(retry.status, 'paid'); assert.equal(f.row().paid_at, paidAt);
  assert.equal(f.state.captures, 1); assert.equal(f.state.notifications.filter(n => n.payment_status === 'paid').length, 1);
});
test('outer API setup errors return private no-store JSON and sanitized correlation logs', async () => {
  const entries = [], originalError = console.error;
  console.error = entry => entries.push(JSON.parse(entry));
  try {
    const response = await onRequest({ env: { get DB() { throw new Error('secret-customer-data'); } },
      request: new Request('https://ctrlseq.com/api/payments/create?secret=not-logged',
        { headers: { 'cf-ray': '0123456789abcdef-MSP' } }) });
    assert.equal(response.status, 503); assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match((await response.json()).error, /answers are saved.*retry/);
    assert.deepEqual(entries, [{ event: 'payment_api_failure', status: 503, route: '/api/payments/create',
      ray: '0123456789abcdef-MSP', kind: 'backend_error' }]);
  } finally { console.error = originalError; }
});
