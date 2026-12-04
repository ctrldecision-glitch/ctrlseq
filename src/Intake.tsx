
import { useEffect, useRef, useState } from "react";
import { completePayPalReturn, pay, paymentRequest, paypalReturn, readSession, saveSession } from "./payments";
import type { FormEvent } from "react";
import heroSource from "./components/Hero.tsx?raw";
import Navbar from "./components/Navbar";

const heroFonts = (
  heroSource.match(/@font-face\s*\{[^}]*\}/g) || []
).join("\n");

export default function Intake() {
  const [status, setStatus] = useState("idle");

  const formRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      const session = readSession();
      for (const control of Array.from(formRef.current!.elements)) {
        if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
          control.value = session.answers[control.name] || "";
          control.readOnly = session.submitted;
        }
      }
      const reconcile = () => {
        const current = readSession();
        if (busy.current || !current.orderId) return;
        paymentRequest("status", current).then(result => {
          if (result.status === "paid") {
            setStatus("success");
            setMessage("Payment received. Order " + result.orderId + ". Remaining balance $124.50 after delivery.");
          }
        }).catch(() => {});
      };
      const returned = paypalReturn();
      if (returned?.action === "return") {
        busy.current = true;
        setStatus("sending");
        completePayPalReturn(session, returned.token).then(result => {
          setStatus("success");
          setMessage("Payment received. Order " + result.orderId + ". Remaining balance $124.50 after delivery.");
        }).catch(error => {
          setStatus("error");
          setMessage(error instanceof Error ? error.message : "Payment could not be confirmed. Please retry.");
        }).finally(() => { busy.current = false; });
      } else {
        if (returned?.action === "cancel") {
          setStatus("error");
          setMessage("Checkout closed. Your answers are saved. Please retry when ready.");
        }
        reconcile();
      }
      const restoreCheckout = (event: PageTransitionEvent) => {
        // Browser Back can restore the page, including the busy redirect state.
        if (event.persisted && busy.current) {
          busy.current = false;
          setStatus("idle");
          setMessage("");
          reconcile();
        }
      };
      window.addEventListener("pageshow", restoreCheckout);
      window.addEventListener("online", reconcile);
      window.addEventListener("focus", reconcile);
      return () => {
        window.removeEventListener("pageshow", restoreCheckout);
        window.removeEventListener("online", reconcile);
        window.removeEventListener("focus", reconcile);
      };
    } catch {
      setMessage("Allow browser storage to save your answers and continue to payment.");
      setStatus("error");
    }
  }, []);

  function saveDraft() {
    try {
      const session = readSession();
      if (!session.submitted) {
        session.answers = Object.fromEntries(new FormData(formRef.current!).entries()) as Record<string, string>;
        saveSession(session);
      }
    } catch {
      setMessage("Allow browser storage to save your answers and continue to payment.");
      setStatus("error");
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setStatus("sending");
    setMessage("");
    async function submit() {
      const session = readSession();
      if (!session.submitted) {
        session.answers = Object.fromEntries(new FormData(formRef.current!).entries()) as Record<string, string>;
        session.submitted = true;
        saveSession(session);
      }
      for (const control of Array.from(formRef.current!.elements)) {
        if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) control.readOnly = true;
      }
      const result = await pay(session);
      if (result.status !== "paid") throw new Error("Payment confirmation is pending. Please retry shortly.");
      setStatus("success");
      setMessage("Payment received. Order " + result.orderId + ". Remaining balance $124.50 after delivery.");
    }
    try {
      if (navigator.locks) {
        await navigator.locks.request("ctrlseq-payment", { ifAvailable: true }, async lock => {
          if (!lock) throw new Error("Checkout is open in another tab. Please continue there.");
          await submit();
        });
      } else {
        await submit();
      }
    } catch (error) {
      if ((error as { status?: number }).status === 400) {
        const session = readSession();
        session.submitted = false;
        saveSession(session);
        for (const control of Array.from(formRef.current!.elements)) {
          if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) control.readOnly = false;
        }
      }
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Payment could not be confirmed. Please retry.");
    } finally {
      busy.current = false;
    }
  }

  return (
    <>
      <Navbar />
      <main className="ctrlseq-intake">
        <style>{`
          ${heroFonts}

          @media (min-width: 768px) {
            .diag-navbar:has(+ .ctrlseq-intake) .diag-navbar__bar {
              max-width: 640px;
              padding-inline: 0;
            }
          }

          .ctrlseq-intake {
            background: #171816;
            color: #EDE9DF;
            min-height: 100vh;
            font-family: 'DIAG Geist', sans-serif;
            padding: 40px 24px 80px;
            box-sizing: border-box;
            -webkit-font-smoothing: antialiased;
          }

          .ctrlseq-intake * {
            box-sizing: border-box;
          }

          .ctrlseq-intake .intake-wrap {
            max-width: 640px;
            margin: 0 auto;
          }

          .ctrlseq-intake h1 {
            font-family: 'DIAG Instrument', serif;
            font-size: clamp(42px, 6vw, 58px);
            font-weight: 400;
            letter-spacing: -1.2px;
            line-height: 1.1;
            margin: 44px 0 12px;
            color: #EDE9DF;
          }

          .ctrlseq-intake p {
            color: #A5A49D;
            font-size: 13px;
            line-height: 1.6;
            margin: 8px 0;
          }

          .ctrlseq-intake form {
            margin-top: 48px;
          }

          .ctrlseq-intake .question {
            margin-bottom: 36px;
          }

          .ctrlseq-intake .number {
            color: #B5A17C;
            font-size: 12px;
            margin-bottom: 10px;
            display: block;
            font-weight: 400;
          }

          .ctrlseq-intake label {
            display: block;
            font-size: 17px;
            font-weight: 500;
            line-height: 1.45;
            color: #EDE9DF;
          }

          .ctrlseq-intake input,
          .ctrlseq-intake textarea {
            display: block;
            width: 100%;
            background: #1D1E1B;
            color: #EDE9DF;
            border: 1px solid #3B3C37;
            border-radius: 4px;
            padding: 15px;
            font: inherit;
            font-size: 16px;
            line-height: 1.5;
            margin-top: 14px;
            outline: none;
            transition: border-color 150ms ease;
          }

          .ctrlseq-intake textarea {
            min-height: 108px;
            resize: vertical;
          }

          .ctrlseq-intake input:focus,
          .ctrlseq-intake textarea:focus {
            border-color: #B5A17C;
          }

          .ctrlseq-intake ::placeholder {
            color: #85867F;
            opacity: 1;
          }

          .ctrlseq-intake .optional {
            margin: 40px 0 32px;
            color: #B5A17C;
            font-size: 13px;
            line-height: 1.6;
          }

          .ctrlseq-intake details.optional-group {
            border: 0;
            padding: 0;
          }

          .ctrlseq-intake .optional-group > .optional {
            color: #B5A17C;
            font-size: 13px;
          }

          .ctrlseq-intake details {
            border-bottom: 1px solid #363733;
            padding-bottom: 22px;
          }

          .ctrlseq-intake summary {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 24px;
            list-style: none;
            cursor: pointer;
            color: #EDE9DF;
            font-size: 17px;
            font-weight: 500;
            line-height: 1.45;
          }

          .ctrlseq-intake summary::-webkit-details-marker {
            display: none;
          }

          .ctrlseq-intake summary::after {
            content: "+";
            color: #B5A17C;
            font-size: 24px;
            font-weight: 400;
            flex-shrink: 0;
          }

          .ctrlseq-intake details[open] summary::after {
            content: "−";
          }

          .ctrlseq-intake summary:focus-visible {
            outline: 2px solid #B5A17C;
            outline-offset: 6px;
          }

          .ctrlseq-intake .toggle-content {
            padding-top: 4px;
          }

          .ctrlseq-intake .email-section {
            padding-top: 30px;
            margin-top: 40px;
          }

          .ctrlseq-intake .payment-summary {
            border-top: 1px solid #363733;
            padding-top: 24px;
            margin-top: 36px;
          }

          .ctrlseq-intake .price-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 16px;
            margin-bottom: 16px;
            font-size: 15px;
          }

          .ctrlseq-intake .total-label {
            color: #A5A49D;
          }

          .ctrlseq-intake .due-price {
            font-size: 28px;
            font-weight: 500;
            letter-spacing: -0.8px;
          }

          .ctrlseq-intake button {
            display: flex;
            align-items: center;
            justify-content: center;
            background: #EDE9DF;
            color: #171816;
            border: 1px solid transparent;
            border-radius: 4px;
            width: 100%;
            padding: 18px 16px;
            font: inherit;
            font-weight: 500;
            font-size: 16px;
            cursor: pointer;
            margin-top: 12px;
            transition: background 150ms ease;
          }

          .ctrlseq-intake button:hover:not(:disabled) {
            background: #DAD6CC;
          }

          .ctrlseq-intake button:focus-visible {
            outline: 2px solid #B5A17C;
            outline-offset: 4px;
          }

          .ctrlseq-intake button:disabled {
            opacity: 0.6;
            cursor: default;
          }

          .ctrlseq-intake .payment-note {
            text-align: center;
            font-size: 12px;
            margin-top: 14px;
            line-height: 1.6;
          }

          .ctrlseq-intake .status {
            border: 1px solid #363733;
            border-radius: 4px;
            padding: 16px;
            margin-top: 20px;
            font-size: 14px;
            line-height: 1.6;
          }

          .ctrlseq-intake .status-error {
            color: #E3B5A8;
            border-color: #76534C;
          }

          @media (max-width: 480px) {
            .ctrlseq-intake {
              padding: 26px 22px 56px;
            }

            .ctrlseq-intake h1 {
              margin-top: 36px;
            }

            .ctrlseq-intake label,
            .ctrlseq-intake summary {
              font-size: 16px;
            }

            .ctrlseq-intake .question {
              margin-bottom: 32px;
            }

          }

          @media (prefers-reduced-motion: reduce) {
            .ctrlseq-intake * {
              transition: none;
            }
          }
        `}</style>

        <div className="intake-wrap">
          <h1>Tell me about your page.</h1>
          <p>A few details before I begin your rewrite.</p>

          <form ref={formRef} onSubmit={handleSubmit} onInput={saveDraft}>
            <div className="question">
              <span className="number">01</span>
              <label htmlFor="url">
                What's your landing page URL?
              </label>
              <p>Paste the page you want fixed.</p>
              <input
                id="url"
                name="landing_page_url"
                type="url"
                placeholder="https://"
                autoComplete="url"
                required
              />
            </div>

            <div className="question">
              <span className="number">02</span>
              <label htmlFor="buyer">
                Who should this page convert?
              </label>
              <p>
                Who they are, where they are now, and where they want to be.
              </p>
              <textarea
                id="buyer"
                name="ideal_buyer"
                placeholder="Example: business coaches earning $5k/month who want to reach $10k/month."
                rows={3}
                required
              />
            </div>

            <div className="question">
              <span className="number">03</span>
              <label htmlFor="action">
                What's the one action you want visitors to take, and what happens right after?
              </label>
              <textarea
                id="action"
                name="conversion_action"
                placeholder="Example: Book a free 30-minute call. I reply within 24 hours."
                rows={3}
                required
              />
            </div>

            <details className="optional-group">
              <summary className="optional">
                Optional. Helps me make your rewrite more precise.
              </summary>
              <div className="question">
                <span className="number">04</span>

                <label htmlFor="waiting" id="waiting-label">
                    What does your ideal customer lose by waiting another month?
                </label>

                  <div className="toggle-content">
                    <p>
                      Revenue, time, opportunities, or anything else. An estimate is fine.
                    </p>
                    <textarea
                      id="waiting"
                      name="cost_of_waiting"
                      aria-labelledby="waiting-label"
                      rows={3}
                    />
                  </div>
              </div>

              <div className="question">
                <span className="number">05</span>

                <label htmlFor="objections" id="objections-label">
                    What do potential clients say when they hesitate or decide not to buy?
                </label>

                  <div className="toggle-content">
                    <p>
                      Real examples if you have them: price, trust, timing.
                    </p>
                    <textarea
                      id="objections"
                      name="buyer_objections"
                      aria-labelledby="objections-label"
                      rows={3}
                    />
                  </div>
              </div>

              <div className="question">
                <span className="number">06</span>

                <label htmlFor="restrictions" id="restrictions-label">
                    Anything I must not change or claim?
                </label>

                  <div className="toggle-content">
                    <p>
                      Specific wording, results you can't promise, or things you don't offer.
                    </p>
                    <textarea
                      id="restrictions"
                      name="restrictions"
                      aria-labelledby="restrictions-label"
                      rows={3}
                    />
                  </div>
              </div>

            </details>

            <div className="email-section">
              <label htmlFor="email">
                Your email address
              </label>
              <p>Where I'll send your completed rewrite.</p>
              <input
                id="email"
                name="email"
                type="email"
                placeholder="you@yourbusiness.com"
                autoComplete="email"
                required
              />
            </div>

            <div className="payment-summary">
              <div className="price-row">
                <span className="total-label">Total</span>
                <span>$249.00</span>
              </div>

              <div className="price-row">
                <span>Due today</span>
                <span className="due-price">$124.50</span>
              </div>

              <button
                type="submit"
                disabled={
                  status === "sending" ||
                  status === "success"
                }
              >
                {status === "sending"
                  ? "Submitting..."
                  : status === "success"
                  ? "Details received"
                  : "Continue to payment ($124.50)"}
              </button>

              <p className="payment-note">
                50% upfront. Remaining $124.50 after delivery.
              </p>

              {status === "success" && (
                <div className="status" role="status">
                  {message}
                </div>
              )}

              {status === "error" && (
                <div
                  className="status status-error"
                  role="alert"
                >
                  {message}
                </div>
              )}
            </div>
          </form>
        </div>
      </main>
    </>
  );
}
