import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/payments.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { paymentRequest } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const nativeFetch = globalThis.fetch;
const message = 'Payment service is temporarily unavailable. Your answers are saved. Please retry.';
const session = () => ({ accessToken: 'a'.repeat(64), orderId: 'CS-existing', paypalOrderId: 'PAYPALORDER0000001',
  answers: { ideal_buyer: 'Saved answer' }, submitted: true });
test.afterEach(() => { globalThis.fetch = nativeFetch; });

for (const status of [200, 400, 403, 502, 522]) {
  test(`HTML HTTP ${status} is retryable and preserves the same answers and order capability`, async () => {
    const saved = session(), before = structuredClone(saved);
    globalThis.fetch = async () => new Response('<!DOCTYPE html><title>Edge or SPA response</title>',
      { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    await assert.rejects(paymentRequest('create', saved, { answers: saved.answers }),
      error => error.message === message && error.status === 503);
    assert.deepEqual(saved, before);
  });
}
for (const body of ['<!DOCTYPE html>', '{', 'null', '[]', '{}', '{"status":"paid"}']) {
  test(`invalid JSON response contract ${JSON.stringify(body)} cannot confirm payment`, async () => {
    globalThis.fetch = async () => new Response(body, { headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(paymentRequest('capture', session()), error => error.message === message && error.status === 503);
  });
}
for (const name of ['TypeError', 'TimeoutError']) {
  test(`${name} is a clear retryable failure`, async () => {
    const saved = session(), before = structuredClone(saved);
    globalThis.fetch = async () => { throw Object.assign(new Error('Internal transport detail'), { name }); };
    await assert.rejects(paymentRequest('create', saved), error => error.message === message && error.status === 503);
    assert.deepEqual(saved, before);
  });
}
test('a real structured validation error retains its status and message', async () => {
  globalThis.fetch = async () => Response.json({ error: 'Complete the required fields.' }, { status: 400 });
  await assert.rejects(paymentRequest('create', session()),
    error => error.status === 400 && error.message === 'Complete the required fields.');
});
test('an invalid JSON error contract cannot unlock submitted answers as a validation error', async () => {
  for (const body of [{}, { error: [] }, { error: '' }]) {
    globalThis.fetch = async () => Response.json(body, { status: 400 });
    await assert.rejects(paymentRequest('create', session()), error => error.status === 503 && error.message === message);
  }
});
test('valid JSON checkout preserves its payload and requests JSON explicitly', async () => {
  const saved = session();
  const reply = { orderId: saved.orderId, status: 'ready', paypalOrderId: saved.paypalOrderId };
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/payments/create');
    assert.equal(init.headers.Accept, 'application/json');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { accessToken: saved.accessToken, orderId: saved.orderId, answers: saved.answers });
    return Response.json(reply);
  };
  assert.deepEqual(await paymentRequest('create', saved, { answers: saved.answers }), reply);
});
