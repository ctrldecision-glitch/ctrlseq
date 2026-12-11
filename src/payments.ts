export interface PaymentSession {
  accessToken: string;
  answers: Record<string, string>;
  submitted: boolean;
  orderId?: string;
  paypalOrderId?: string;
}
const storageKey = 'ctrlseq-intake-payment-v1';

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
function unavailablePayment() {
  return Object.assign(new Error('Payment service is temporarily unavailable. Your answers are saved. Please retry.'),
    { status: 503 });
}
export async function paymentRequest(path: string, session: PaymentSession, extra = {}) {
  let response: Response;
  let data;
  try {
    response = await fetch('/api/payments/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ accessToken: session.accessToken, orderId: session.orderId, ...extra }),
      signal: AbortSignal.timeout(20000),
    });
    // Edge errors and a static fallback can be HTML, including HTTP 200.
    // Never treat those responses as validation errors or reset the saved session.
    if (response.redirected || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw unavailablePayment();
    }
    data = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        (response.ok && (!['ready', 'pending', 'paid'].includes(data.status) || typeof data.orderId !== 'string' || !data.orderId)) ||
        (!response.ok && (typeof data.error !== 'string' || !data.error))) {
      throw unavailablePayment();
    }
  } catch {
    throw unavailablePayment();
  }
  if (!response.ok) {
    const error = new Error(typeof data.error === 'string' && data.error ? data.error :
      'Payment service is temporarily unavailable. Your answers are saved. Please retry.');
    Object.assign(error, { status: response.status });
    throw error;
  }
  return data;
}
export async function pay(session: PaymentSession) {
  const order = await paymentRequest('create', session, { answers: session.answers });
  session.orderId = order.orderId;
  session.paypalOrderId = order.paypalOrderId || session.paypalOrderId;
  saveSession(session);
  if (order.status === 'paid') return order;
  const url = new URL(order.approvalUrl);
  if (url.protocol !== 'https:' || url.hostname !== 'www.sandbox.paypal.com' || url.username || url.password ||
      url.port || !['/checkoutnow', '/webapps/hermes'].includes(url.pathname) || url.searchParams.get('token') !== session.paypalOrderId) {
    throw new Error('Checkout could not be verified. Your answers are saved. Please retry.');
  }
  // Navigate this tab and retain Back history. A cached page can keep this
  // promise and its Web Lock alive, so settle it when Back restores the page.
  return new Promise<never>((_, reject) => {
    const restoreCheckout = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      window.removeEventListener('pageshow', restoreCheckout);
      reject(new Error('Checkout closed. Your answers are saved. Please retry when ready.'));
    };
    window.addEventListener('pageshow', restoreCheckout);
    try {
      window.location.assign(url.href);
    } catch (error) {
      window.removeEventListener('pageshow', restoreCheckout);
      reject(error);
    }
  });
}
export function paypalReturn() {
  const url = new URL(window.location.href);
  const action = url.searchParams.get('paypal');
  if (!['return', 'cancel'].includes(action || '')) return null;
  const token = url.searchParams.get('token');
  for (const name of ['paypal', 'token', 'PayerID', 'paymentId', 'ba_token']) url.searchParams.delete(name);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return { action, token };
}
export async function completePayPalReturn(session: PaymentSession, token: string | null) {
  if (!session.orderId || !token || token !== session.paypalOrderId) {
    throw new Error('Payment order could not be verified. Please contact CTRLSEQ with your order ID.');
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await paymentRequest('capture', session, { paypalOrderId: token });
      if (result.status === 'paid') return result;
    } catch (error) {
      if ([400, 401, 403, 404].includes((error as { status?: number }).status || 0)) throw error;
    }
    if (attempt < 4) await new Promise(resolve => window.setTimeout(resolve, 2000));
  }
  throw new Error('Payment confirmation is pending. Your answers are saved. Please retry to check this order.');
}
