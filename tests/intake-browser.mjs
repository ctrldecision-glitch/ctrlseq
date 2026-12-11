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
  const pageTargets = async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
    .filter(target => target.type === 'page').map(target => target.id).sort();
  const initialPages = await pageTargets();
  const popupRequests = [];
  ws.addEventListener('message', ({data}) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Page.windowOpen') popupRequests.push(msg.params.url);
  });

  await call('Network.setBlockedURLs', { urls: ['*://formspree.io/*', '*://fonts.gstatic.com/*', '*://checkout.razorpay.com/*'] });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.apiRequests = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (!String(url).startsWith('/api/payments/')) return nativeFetch(url, options);
      const data = JSON.parse(options.body);
      window.apiRequests.push({url, data});
      const paid = localStorage.getItem('fixturePaid') === 'true';
      const fixtureOrderId = localStorage.getItem('fixtureOrderId') || 'CS-fixture';
      const mode = localStorage.getItem('fixtureMode') || 'cancel';
      if (String(url).endsWith('/create')) {
        localStorage.setItem('fixtureCreateCalls', String(Number(localStorage.getItem('fixtureCreateCalls') || 0) + 1));
        localStorage.setItem('fixtureLastCreate', JSON.stringify(data));
        if (window.holdCreate) return new Promise(resolve => {window.releaseCreate = () => resolve(Response.json({error:'Interrupted test request'}, {status:502}));});
        if (mode.startsWith('html-')) return Promise.resolve(new Response('<!DOCTYPE html><title>Cloudflare error or static fallback</title>',
          {status:Number(mode.slice(5)),headers:{'Content-Type':'text/html; charset=utf-8'}}));
        if (mode === 'invalid-json') return Promise.resolve(new Response('<!DOCTYPE html>', {headers:{'Content-Type':'application/json'}}));
        if (mode === 'invalid-error') return Promise.resolve(Response.json({}, {status:400}));
        if (mode === 'network-error') return Promise.reject(new TypeError('Failed to fetch'));
        if (mode === 'failure') return Promise.resolve(Response.json({error:'Payment service is unavailable. Your answers are saved. Please retry.'}, {status:502}));
        return Promise.resolve(Response.json({orderId:fixtureOrderId, status:paid?'paid':'ready', paypalOrderId:'PAYPALORDER0000001',
          approvalUrl:'https://www.sandbox.paypal.com/checkoutnow?token=PAYPALORDER0000001',amount:12450,currency:'USD'}));
      }
      if (String(url).endsWith('/capture')) {
        if (mode === 'pending') return Promise.resolve(Response.json({orderId:fixtureOrderId,status:'pending'}));
        if (data.paypalOrderId !== 'PAYPALORDER0000001') return Promise.resolve(Response.json({error:'Wrong order'}, {status:409}));
        localStorage.setItem('fixturePaid','true');
        return Promise.resolve(Response.json({orderId:fixtureOrderId,status:'paid'}));
      }
      return Promise.resolve(Response.json({orderId:fixtureOrderId,status:paid?'paid':'pending'}));
    };
  ` });
  const origin = process.argv[2] || 'http://127.0.0.1:8788';
  // Fulfill a fake hosted approval page before network access. No real account or payment is used.
  let checkoutOpens = 0;
  let checkoutAction = 'cancel';
  await call('Fetch.enable', { patterns: [{urlPattern:'https://www.sandbox.paypal.com/*', requestStage:'Request'}] });
  async function fulfillCheckout(requestId, action) {
    const target=origin+'/intake?paypal='+action+'&token=PAYPALORDER0000001&PayerID=FIXTURE';
    const html=action === 'hold'
      ? '<!doctype html><title>Mock Sandbox approval</title><button id="approve">Mock approval ready</button>'
      : '<!doctype html><title>Mock Sandbox approval</title><script>location.replace('+JSON.stringify(target)+')</script>';
    await call('Fetch.fulfillRequest',{requestId,responseCode:200,
      responseHeaders:[{name:'Content-Type',value:'text/html'}],body:Buffer.from(html).toString('base64')});
  }
  ws.addEventListener('message', ({data}) => {
    const msg=JSON.parse(data);
    if (msg.method !== 'Fetch.requestPaused') return;
    checkoutOpens++;
    fulfillCheckout(msg.params.requestId, checkoutAction).catch(()=>{});
  });
  for (const [name, width, height] of [['desktop',1440,1000],['tablet',768,1024],['mobile',390,844],['small-mobile',320,740]]) {
    checkoutAction = 'cancel';
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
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
      window.holdCreate=true;
      document.querySelector('button').click();
      true;
    `);
    await eventually(() => evaluate('!!window.releaseCreate'), 'busy checkout request');
    assert.equal(await evaluate('document.querySelector("button").disabled'), true);
    // Simulate a persisted-page restore while checkout is busy, without navigating.
    await evaluate('window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true})); true');
    await eventually(() => evaluate('!document.querySelector("button").disabled'), 'Browser Back restores retry button');
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'), true);
    await evaluate('window.releaseCreate(); window.holdCreate=false; true');
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("Interrupted test request")'), 'interrupted creation');
    await evaluate('document.querySelector("button").click(); true');
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("Checkout closed")').catch(()=>false), 'cancellation');
    assert.equal(await evaluate('location.search'), '');
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'), true);
    await call('Page.reload');
    await eventually(() => evaluate('document.querySelector("#buyer")?.value === "Smoke audience"').catch(() => false), 'restored answers');
    await evaluate("localStorage.setItem('fixtureMode','failure'); document.querySelector('button').click(); true");
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("Payment service is unavailable")'), 'failure');
    const beforeEdgeError = await evaluate('JSON.parse(localStorage.getItem("ctrlseq-intake-payment-v1"))');
    const opensBeforeEdgeError = checkoutOpens;
    for (const mode of ['html-200','html-400','html-522','invalid-json','invalid-error','network-error']) {
      await evaluate(`localStorage.setItem('fixtureMode',${JSON.stringify(mode)}); document.querySelector('button').click(); true`);
      await eventually(() => evaluate('!document.querySelector("button").disabled && document.querySelector("[role=alert]")?.textContent === "Payment service is temporarily unavailable. Your answers are saved. Please retry."'), mode + ' safe retry');
      assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("ctrlseq-intake-payment-v1"))'), beforeEdgeError);
      assert.equal(await evaluate('document.querySelector("#buyer").value'), 'Smoke audience');
      assert.equal(await evaluate('document.querySelector("#buyer").readOnly'), true);
      assert.equal(await evaluate('document.querySelector("[role=status]") === null'), true);
      assert.equal(checkoutOpens, opensBeforeEdgeError);
    }
    checkoutAction='return';
    await evaluate("localStorage.setItem('fixtureMode','pending'); document.querySelector('button').click(); true");
    await eventually(() => evaluate('document.querySelector("[role=alert]")?.textContent.includes("confirmation is pending")').catch(()=>false), 'unconfirmed capture');
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'), true);
    // A late capture is discovered on reconnect without opening another Checkout.
    const opens = checkoutOpens;
    await evaluate("localStorage.setItem('fixturePaid','true'); window.dispatchEvent(new Event('online')); true");
    await eventually(() => evaluate('document.querySelector("[role=status]")?.textContent.includes("Payment received. Order CS-fixture")'), 'late capture reconciliation');
    assert.equal(checkoutOpens, opens);
    assert.equal(await evaluate('document.querySelector("button").disabled'), true);
    // Fresh session exercises the normal Checkout handler and verification.
    await evaluate('localStorage.clear(); true');
    await call('Page.reload');
    await eventually(() => evaluate('!!document.querySelector("#email")').catch(() => false), 'fresh success');
    await evaluate(`
      localStorage.setItem('fixtureMode','success');
      document.querySelector('#url').value='https://example.com/';
      document.querySelector('#buyer').value='Smoke audience';
      document.querySelector('#action').value='Book a call';
      document.querySelector('#email').value='intake@example.com';
      document.querySelector('button').click(); true;
    `);
    await eventually(() => evaluate('document.querySelector("[role=status]")?.textContent.includes("Payment received.")').catch(()=>false), 'successful verified payment');
    console.log(name + ' passed layout, toggles, HTML/invalid JSON/network failure recovery, saved capability/answers, Back, cancellation, pending capture, reconnect, and successful verification');
  }
  for (const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
    await call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<768});
    await call('Page.navigate',{url:origin+'/intake'});
    await eventually(()=>evaluate('!!document.querySelector("#email")').catch(()=>false),'legacy test page');
    await evaluate(`
      localStorage.clear();
      localStorage.setItem('ctrlseq-intake-payment-v1',JSON.stringify({accessToken:'c'.repeat(64),submitted:true,
        orderId:'CS-5d866eea0aa04a56ac8dbdf8ee2a7ced',answers:{landing_page_url:'https://example.com/',
          ideal_buyer:'Saved historical audience',conversion_action:'Book a call',email:'intake@example.com'}}));
      localStorage.setItem('fixtureOrderId','CS-PP-5d866eea0aa04a56ac8dbdf8ee2a7ced'); true;
    `);
    await call('Page.reload');
    await eventually(()=>evaluate('document.querySelector("#buyer")?.value === "Saved historical audience"').catch(()=>false),'legacy answers');
    assert.equal(await evaluate('document.querySelector("#buyer").readOnly'),true);
    checkoutAction='cancel';
    await evaluate('document.querySelector("button").click(); true');
    await eventually(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("Checkout closed")').catch(()=>false),'handoff cancellation');
    const saved=await evaluate('JSON.parse(localStorage.getItem("ctrlseq-intake-payment-v1"))');
    assert.equal(saved.orderId,'CS-PP-5d866eea0aa04a56ac8dbdf8ee2a7ced');
    assert.equal(saved.accessToken,'c'.repeat(64));
    assert.equal(saved.answers.ideal_buyer,'Saved historical audience');
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'),true);
    checkoutAction='return';
    await evaluate("localStorage.setItem('fixtureMode','success'); document.querySelector('button').click(); true");
    await eventually(()=>evaluate('document.querySelector("[role=status]")?.textContent.includes("Payment received. Order CS-PP-5d866eea0aa04a56ac8dbdf8ee2a7ced")').catch(()=>false),'verified successor');
    assert.equal(await evaluate('document.querySelector("button").disabled'),true);
    assert.equal(await evaluate('typeof window.Razorpay'), 'undefined');
    console.log(name+' passed saved Razorpay session handoff, preserved answers/capability, cancellation, retry and verified PayPal successor');
  }
  for (const [name,width,height] of [['desktop',1440,1000],['tablet',768,1024],['mobile',390,844],['small-mobile',320,740]]) {
    await call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<768});
    await call('Page.navigate',{url:origin+'/intake'});
    await eventually(()=>evaluate('!!document.querySelector("#email")').catch(()=>false),'same-tab intake');
    await evaluate('localStorage.clear(); true');
    await call('Page.reload');
    await eventually(()=>evaluate('!!document.querySelector("#email")').catch(()=>false),'fresh same-tab intake');
    await evaluate(`
      document.querySelector('summary').click();
      const answers = {url:'https://example.com/',buyer:'Preserved audience',action:'Book a call',
        waiting:'Preserved cost',objections:'Preserved objection',restrictions:'Preserved restriction',email:'intake@example.com'};
      for (const [id,value] of Object.entries(answers)) document.getElementById(id).value=value;
      document.querySelector('#buyer').dispatchEvent(new Event('input',{bubbles:true})); true;
    `);
    const draft=await evaluate('JSON.parse(localStorage.getItem("ctrlseq-intake-payment-v1"))');
    checkoutAction='hold';
    await evaluate('document.querySelector("button").click(); true');
    await eventually(()=>evaluate('location.href === "https://www.sandbox.paypal.com/checkoutnow?token=PAYPALORDER0000001" && !!document.querySelector("#approve")').catch(()=>false),'interactive approval in original tab');
    assert.deepEqual(await pageTargets(),initialPages,'PayPal must use the original tab');
    const history=await call('Page.getNavigationHistory');
    const intake=history.entries.slice(0,history.currentIndex).reverse().find(entry=>entry.url===origin+'/intake');
    assert.ok(intake,'Intake must remain in browser Back history');
    await call('Page.navigateToHistoryEntry',{entryId:intake.id});
    await eventually(()=>evaluate('location.pathname === "/intake" && !!document.querySelector("#email") && !document.querySelector("button").disabled').catch(()=>false),'real browser Back restores usable intake');
    const saved=await evaluate('JSON.parse(localStorage.getItem("ctrlseq-intake-payment-v1"))');
    assert.deepEqual(saved.answers,draft.answers,'Back must preserve every intake answer');
    assert.equal(saved.accessToken,draft.accessToken);
    assert.equal(saved.orderId,'CS-fixture');
    assert.equal(saved.paypalOrderId,'PAYPALORDER0000001');
    assert.equal(saved.submitted,true);
    assert.equal(await evaluate('localStorage.getItem("fixtureCreateCalls")'),'1','Back must not create an order');
    assert.equal(await evaluate('document.querySelector("#buyer").value'),'Preserved audience');
    assert.equal(await evaluate('document.querySelector("#buyer").readOnly'),true);
    assert.equal(await evaluate('document.querySelector("[role=status]") === null'),true,'Navigation is never payment proof');
    checkoutAction='cancel';
    await evaluate('document.querySelector("button").click(); true');
    await eventually(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("Checkout closed")').catch(()=>false),'cancellation after Back');
    assert.equal(await evaluate('localStorage.getItem("fixtureCreateCalls")'),'2');
    const retry=await evaluate('JSON.parse(localStorage.getItem("fixtureLastCreate"))');
    assert.equal(retry.orderId,saved.orderId);
    assert.equal(retry.accessToken,saved.accessToken);
    assert.deepEqual(retry.answers,saved.answers);
    assert.deepEqual(await evaluate('JSON.parse(localStorage.getItem("ctrlseq-intake-payment-v1"))'),saved);
    assert.deepEqual(await pageTargets(),initialPages);
    checkoutAction='return';
    await evaluate("localStorage.setItem('fixtureMode','success'); document.querySelector('button').click(); true");
    await eventually(()=>evaluate('document.querySelector("[role=status]")?.textContent.includes("Payment received. Order CS-fixture")').catch(()=>false),'verified return after Back and cancellation');
    const capture=await evaluate('window.apiRequests.find(request=>request.url.endsWith("/capture"))');
    assert.equal(capture.data.orderId,saved.orderId);
    assert.equal(capture.data.accessToken,saved.accessToken);
    assert.equal(capture.data.paypalOrderId,saved.paypalOrderId);
    assert.equal(await evaluate('location.search'),'');
    assert.deepEqual(await pageTargets(),initialPages);
    console.log(name+' passed same-tab approval, actual browser Back, saved answers/order, cancellation, retry and verified return');
  }
  assert.deepEqual(popupRequests,[],'Checkout must never request a popup or another tab');
  assert.deepEqual(exceptions, [], 'Unexpected browser runtime exceptions');
} finally {
  ws?.close();
  const exited = new Promise(resolve => chromium.once('exit', resolve));
  chromium.kill();
  await Promise.race([exited, pause(1500)]);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
