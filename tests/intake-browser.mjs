import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';

const profile = await mkdtemp('/tmp/ctrlseq-smoke-profile.');
const chromium = spawn('chromium', [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-background-networking',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { env: { ...process.env, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile }, stdio: 'ignore' });

async function eventually(read, description) {
  for (let attempt = 0; attempt < 180; attempt++) {
    const result = await read();
    if (result) return result;
    await pause(100);
  }
  throw new Error('Timed out waiting for ' + description);
}

let ws;
try {
  const port = await eventually(
    () => readFile(profile + '/DevToolsActivePort', 'utf8').then(data => data.split('\n')[0], () => null),
    'headless Chromium'
  );
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let requestId = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails);
    const request = pending.get(msg.id);
    if (request) {
      pending.delete(msg.id);
      if (msg.error) request.reject(new Error(msg.error.message));
      else request.resolve(msg.result);
    }
  });

  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }

  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');

  await call('Network.setBlockedURLs', { urls: ['*://formspree.io/*', '*://fonts.gstatic.com/*', '*://checkout.razorpay.com/*'] });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.paymentMode = 'cancel';
    window.verifiedPaid = false;
    window.checkoutOpens = 0;
    window.apiRequests = [];
    window.Razorpay = class {
      constructor(options) { this.options = options; }
      on(event, handler) { this.failed = handler; }
      close() {}
      open() {
        window.checkoutOpens++;
        if (window.paymentMode === 'cancel') this.options.modal.ondismiss();
        else if (window.paymentMode === 'failure') this.failed();
        else this.options.handler({ razorpay_order_id: 'order_fixture', razorpay_payment_id: 'pay_fixture', razorpay_signature: 'fixture' });
      }
    };
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (!String(url).startsWith('/api/payments/')) return nativeFetch(url, options);
      const data = JSON.parse(options.body);
      window.apiRequests.push({url, data});
      if (String(url).endsWith('/create')) {
        return Promise.resolve(Response.json({orderId: 'CS-fixture', status: window.verifiedPaid ? 'paid' : 'ready',
          razorpayOrderId: 'order_fixture', keyId: 'rzp_test_fixture', amount: 12450, currency: 'USD'}));
      }
      if (String(url).endsWith('/verify')) {
        if (window.paymentMode === 'pending') return Promise.resolve(Response.json({error: 'Capture pending'}, {status: 409}));
        window.verifiedPaid = true;
      }
      return Promise.resolve(Response.json({orderId: 'CS-fixture', status: window.verifiedPaid ? 'paid' : 'pending'}));
    };
  ` });
  const origin = process.argv[2] || 'http://127.0.0.1:8788';
  for (const [name, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name === 'mobile' });
    await call('Page.navigate', { url: origin + '/intake' });
    await eventually(() => evaluate('!!document.querySelector("#email")').catch(() => false), 'intake');
    await evaluate('localStorage.clear(); true');
    await call('Page.reload');
    await eventually(() => evaluate('!!document.querySelector("#email")').catch(() => false), 'fresh intake');
    assert.equal(await evaluate('document.querySelector("button").textContent'), 'Continue to payment ($124.50)');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    assert.equal(await evaluate('getComputedStyle(document.querySelector("main")).backgroundColor'), 'rgb(23, 24, 22)');
    assert.equal(await evaluate('document.querySelectorAll("details").length'), 1);
    assert.equal(await evaluate('document.querySelector("summary").textContent.trim()'), 'Optional. Helps me make your rewrite more precise.');
    assert.equal(await evaluate('document.querySelector("details").open'), false);
    assert.deepEqual(await evaluate('Array.from(document.querySelector("form").elements).filter(e=>e.name).map(e=>e.name)'), [
      'landing_page_url', 'ideal_buyer', 'conversion_action',
      'cost_of_waiting', 'buyer_objections', 'restrictions', 'email',
    ]);
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".ctrlseq-intake .number")).map(e=>e.textContent)'), [
      '01', '02', '03', '04', '05', '06',
    ]);
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const { writeFile } = await import('node:fs/promises');
    await writeFile('/tmp/ctrlseq-' + name + '.png', Buffer.from(data, 'base64'));
    await evaluate(`
      document.querySelector('summary').click();
      if (!document.querySelector('details').open) throw new Error('Toggle failed');
      document.querySelector('#url').value = 'https://example.com/';
      document.querySelector('#buyer').value = 'Smoke audience';
      document.querySelector('#action').value = 'Book a call';
      document.querySelector('#email').value = 'intake@example.com';
      document.querySelector('#buyer').dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('button').click();
      true;
    `);
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("Checkout closed")'), 'cancellation');
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'), true);
    await call('Page.reload');
    await eventually(() => evaluate('document.querySelector("#buyer")?.value === "Smoke audience"').catch(() => false), 'restored answers');
    await evaluate("window.paymentMode='failure'; document.querySelector('button').click(); true");
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("Payment failed")'), 'failure');
    await evaluate("window.paymentMode='pending'; document.querySelector('button').click(); true");
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("confirmation is pending")'), 'unconfirmed capture');
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'), true);
    // A late capture is discovered on reconnect without opening another Checkout.
    const opens = await evaluate('window.checkoutOpens');
    await evaluate("window.verifiedPaid=true; window.dispatchEvent(new Event('online')); true");
    await eventually(() => evaluate('document.querySelector("[role=status]")?.textContent.includes("Payment received. Order CS-fixture")'), 'late capture reconciliation');
    assert.equal(await evaluate('window.checkoutOpens'), opens);
    assert.equal(await evaluate('document.querySelector("button").disabled'), true);
    // Fresh session exercises the normal Checkout handler and verification.
    await evaluate('localStorage.clear(); true');
    await call('Page.reload');
    await eventually(() => evaluate('!!document.querySelector("#email")').catch(() => false), 'fresh success');
    await evaluate(`
      window.paymentMode='success';
      document.querySelector('#url').value='https://example.com/';
      document.querySelector('#buyer').value='Smoke audience';
      document.querySelector('#action').value='Book a call';
      document.querySelector('#email').value='intake@example.com';
      document.querySelector('button').click(); true;
    `);
    await eventually(() => evaluate('document.querySelector("[role=status]")?.textContent.includes("Payment received.")'), 'successful verified payment');
    console.log(name + ' passed layout, toggles, cancellation, failure, reload recovery, pending capture, reconnect, and successful verification');
  }
  assert.deepEqual(exceptions, [], 'Unexpected browser runtime exceptions');
} finally {
  ws?.close();
  const exited = new Promise(resolve => chromium.once('exit', resolve));
  chromium.kill();
  await Promise.race([exited, pause(1500)]);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
