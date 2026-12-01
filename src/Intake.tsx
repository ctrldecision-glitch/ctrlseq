
import { useState } from "react";
import type { FormEvent } from "react";
import heroSource from "./components/Hero.tsx?raw";
import navbarSource from "./components/Navbar.tsx?raw";

const heroFonts = (
  heroSource.match(/@font-face\s*\{[^}]*\}/g) || []
).join("\n");

const logoSvg =
  navbarSource.match(/const logoSvg\s*=\s*`([\s\S]*?)`/)?.[1] || "";

export default function Intake() {
  const [status, setStatus] = useState("idle");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("sending");

    try {
      const response = await fetch(
        "https://formspree.io/f/mljbqbjn",
        {
          method: "POST",
          body: new FormData(e.currentTarget),
          headers: { Accept: "application/json" },
        }
      );

      setStatus(response.ok ? "success" : "error");
    } catch {
      setStatus("error");
    }
  }

  return (
    <main className="ctrlseq-intake">
      <style>{`
        ${heroFonts}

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

        .ctrlseq-intake .intake-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 24px;
          border-bottom: 1px solid #363733;
        }

        .ctrlseq-intake .brand {
          display: block;
          line-height: 0;
        }

        .ctrlseq-intake .brand svg {
          display: block;
          width: auto;
          height: 20.4px;
        }

        .ctrlseq-intake .eyebrow {
          font-size: 11px;
          letter-spacing: 1.5px;
          color: #A5A49D;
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
          font-size: 14px;
          line-height: 1.6;
          margin: 8px 0;
        }

        .ctrlseq-intake form {
          margin-top: 40px;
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
          font-size: 18px;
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
          border-top: 1px solid #363733;
          padding-top: 26px;
          margin: 40px 0 32px;
          color: #B5A17C;
          font-size: 13px;
          line-height: 1.6;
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
          font-size: 18px;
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
          border-top: 1px solid #363733;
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

          .ctrlseq-intake .intake-header {
            padding-bottom: 20px;
          }

          .ctrlseq-intake h1 {
            margin-top: 36px;
          }

          .ctrlseq-intake label,
          .ctrlseq-intake summary {
            font-size: 17px;
          }

          .ctrlseq-intake .question {
            margin-bottom: 32px;
          }

          .ctrlseq-intake .brand svg {
            height: 17px;
          }

          .ctrlseq-intake .eyebrow {
            font-size: 10px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .ctrlseq-intake * {
            transition: none;
          }
        }
      `}</style>

      <div className="intake-wrap">
        <header className="intake-header">
          <span
            className="brand"
            role="img"
            aria-label="CTRLSEQ"
            dangerouslySetInnerHTML={{ __html: logoSvg }}
          />
          <span className="eyebrow">CLIENT INTAKE</span>
        </header>

        <h1>Tell me about your page.</h1>
        <p>A few details before I begin your rewrite.</p>

        <form
          onSubmit={handleSubmit}
          onInvalidCapture={(event) => {
            const field = event.target as HTMLElement;
            const details = field.closest("details");

            if (details) {
              details.open = true;
            }
          }}
        >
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

            <details>
              <summary id="action-label">
                What's the one action you want visitors to take, and what happens right after?
              </summary>

              <div className="toggle-content">
                <textarea
                  id="action"
                  name="conversion_action"
                  aria-labelledby="action-label"
                  placeholder="Example: Book a free 30-minute call. I reply within 24 hours."
                  rows={3}
                  required
                />
              </div>
            </details>
          </div>

          <div className="optional">
            Optional. Helps me make your rewrite more precise.
          </div>

          <div className="question">
            <span className="number">04</span>

            <details>
              <summary id="waiting-label">
                What does your ideal customer lose by waiting another month?
              </summary>

              <div className="toggle-content">
                <p>
                  Revenue, time, opportunities, or anything else. An estimate is fine.
                </p>
                <textarea
                  id="waiting"
                  name="cost_of_waiting"
                  aria-labelledby="waiting-label"
                  placeholder="Your answer"
                  rows={3}
                />
              </div>
            </details>
          </div>

          <div className="question">
            <span className="number">05</span>

            <details>
              <summary id="objections-label">
                What do potential clients say when they hesitate or decide not to buy?
              </summary>

              <div className="toggle-content">
                <p>
                  Real examples if you have them: price, trust, timing.
                </p>
                <textarea
                  id="objections"
                  name="buyer_objections"
                  aria-labelledby="objections-label"
                  placeholder="Your answer"
                  rows={3}
                />
              </div>
            </details>
          </div>

          <div className="question">
            <span className="number">06</span>
            <label htmlFor="restrictions">
              Anything I must not change or claim?
            </label>
            <p>
              Specific wording, results you can't promise, or things you don't offer.
            </p>
            <textarea
              id="restrictions"
              name="restrictions"
              placeholder="Your answer"
              rows={3}
            />
          </div>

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
                Your details have been received.
                Online payment is not yet available.
              </div>
            )}

            {status === "error" && (
              <div
                className="status status-error"
                role="alert"
              >
                Submission failed. Please try again.
              </div>
            )}
          </div>
        </form>
      </div>
    </main>
  );
}
