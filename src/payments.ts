export interface PaymentSession {
  accessToken: string;
  answers: Record<string, string>;
  submitted: boolean;
  orderId?: string;
}
interface CheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface Checkout {
  open(): void;
  close(): void;
  on(event: string, handler: () => void): void;
}
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => Checkout;
  }
}
const storageKey = 'ctrlseq-intake-payment-v1';
let scriptPromise: Promise<void> | undefined;

export function readSession(): PaymentSession {
  const saved = localStorage.getItem(storageKey);
  if (saved) return JSON.parse(saved);
  const accessToken = Array.from(crypto.getRandomValues(new Uint8Array(32)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const session = { accessToken, answers: {}, submitted: false };
  saveSession(session);
  return session;
}
export function saveSession(session: PaymentSession) {
  localStorage.setItem(storageKey, JSON.stringify(session));
}
export async function paymentRequest(path: string, session: PaymentSession, extra = {}) {
  const response = await fetch('/api/payments/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken: session.accessToken, orderId: session.orderId, ...extra }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Payment could not be confirmed. Please retry.');
    Object.assign(error, { status: response.status });
    throw error;
  }
  return data;
}
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => fail(), 15000);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      scriptPromise = undefined;
      reject(new Error('Checkout could not load. Your answers are saved. Please retry.'));
    }
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.Razorpay) resolve();
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return scriptPromise;
}
export async function pay(session: PaymentSession) {
  const order = await paymentRequest('create', session, { answers: session.answers });
  session.orderId = order.orderId;
  saveSession(session);
  if (order.status === 'paid') return order;
  await loadCheckout();
  const result = await new Promise<CheckoutResponse>((resolve, reject) => {
    let completed = false;
    const checkout = new window.Razorpay!({
      key: order.keyId, order_id: order.razorpayOrderId,
      amount: order.amount, currency: order.currency,
      name: 'CTRLSEQ', description: 'Upfront payment',
      prefill: { email: session.answers.email },
      notes: { ctrlseq_order_id: order.orderId },
      handler: (response: CheckoutResponse) => { completed = true; resolve(response); },
      modal: { ondismiss: () => {
        if (!completed) reject(new Error('Checkout closed. Your answers are saved. Please retry when ready.'));
      } },
    });
    checkout.on('payment.failed', () => {
      completed = true;
      checkout.close();
      reject(new Error('Payment failed. Your answers are saved. Please retry.'));
    });
    checkout.open();
  });
  try {
    return await paymentRequest('verify', session, result);
  } catch {
    // Capture and webhooks can arrive after Checkout returns or the network drops.
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise(resolve => window.setTimeout(resolve, 2000));
      try {
        const status = await paymentRequest('status', session);
        if (status.status === 'paid') return status;
      } catch { /* Retain the same order for the next reconciliation attempt. */ }
    }
    throw new Error('Payment confirmation is pending. Your answers are saved. Please retry to check this order.');
  }
}
