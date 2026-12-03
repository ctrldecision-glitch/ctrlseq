# CTRLSEQ test payments

The integration accepts Razorpay test keys only. It creates a USD 124.50 deposit order, verifies server-side capture, and tracks the remaining USD 124.50 balance. Total service price is USD 249.00. Enabling live payments requires a separate reviewed code change and explicit authorization.

## Setup checklist

1. In the Razorpay Dashboard, switch to Test Mode and generate a test API key pair. Confirm that your merchant account supports USD orders and international payments. Configure automatic capture in Payment Capture settings. An authorized payment stays pending until Razorpay reports it captured.
2. Create a D1 database with the commands below. Replace the explicit database ID placeholder in wrangler.toml with the real ID. Bind it as DB for the Pages environment being deployed. Use a separate D1 database and test secrets for preview deployments.
3. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET as encrypted server-side secrets under the Pages project's Settings, Variables and Secrets. Set the webhook secret to a securely generated value you also enter in Razorpay. Redeploy after changes. The key ID is returned to Checkout as required by Razorpay. The key secret and webhook secret stay server-side. VITE_* variables must never contain secrets.
4. Apply the migration to the selected remote database before deploying. Build with npm run build and deploy through Pages Git integration or the Wrangler command below from the repository root so Pages includes functions/.
5. In Razorpay Test Mode, add an active webhook for https://ctrlseq.com/api/payments/webhook with the matching webhook secret. Subscribe to payment.captured and order.paid. Use the corresponding HTTPS hostname when testing a preview. Inspect webhook deliveries and retry failed deliveries after correcting configuration.
6. In Formspree, open form mljbqbjn and configure its email notification recipients. Confirm both intake and paid notifications arrive. The server sends the existing intake answers with ctrlseq_order_id and payment_status=pending before opening Checkout. A verified capture webhook sends a second submission with the same ID and payment_status=paid, amount_paid=124.50 and outstanding_balance=124.50.
7. Deploy the scheduled notification recovery Worker using wrangler.notifications.toml. Set its database_id to the same D1 database as Pages. Its cron runs every five minutes and needs only the DB binding. Keep preview recovery isolated with a separate Worker name and preview database. Verify a scheduled run in the Worker's invocation logs. Allow up to 15 minutes for a new cron trigger to propagate.
8. Built-in D1 limits protect order creation independently of submission tokens. Review the documented limits below against expected traffic. Additional Cloudflare edge rate limiting can protect request-processing costs during distributed attacks. Keep Razorpay webhooks outside interactive challenges. Restrict Cloudflare and Formspree account access, and set a customer-data retention policy.
9. Complete a real Razorpay Test Mode payment and check D1, Formspree, and Razorpay agree. Verify cancellation, failed test payment, different Checkout email, webhook retries, and a page reload after payment. Production acceptance depends on this check with your account and configuration.

Run authenticated Cloudflare commands on your machine or in a securely connected environment. They create and deploy resources.

```sh
npm ci
npx wrangler@4.170.0 d1 create ctrlseq-orders
# Set the returned database_id in wrangler.toml before continuing.
npx wrangler@4.170.0 d1 migrations apply ctrlseq-orders --remote
npm run build
npx wrangler@4.170.0 pages deploy dist --project-name ctrlseq
# Set the same database_id in wrangler.notifications.toml before deploying recovery.
npx wrangler@4.170.0 deploy --config wrangler.notifications.toml
```

For local development, put test credentials in the ignored .dev.vars file using the same three variable names. Keep values out of commits and terminal logs. Local D1 uses separate storage.

```sh
npx wrangler@4.170.0 d1 migrations apply ctrlseq-orders --local
npm run build
npx wrangler@4.170.0 pages dev dist --port 8788
```

Vite alone serves the frontend. Pages Functions require Wrangler or an actual Pages deployment.

## Merchant lookup and notifications

| Location | How to find a client | What to check |
| --- | --- | --- |
| Cloudflare dashboard, Storage and databases, D1, ctrlseq-orders, Console | Query orders by its CS- order ID | Authoritative local payment status, captured payment ID, amount, currency, emails, balance, timestamps and notification delivery |
| Razorpay Dashboard in Test Mode, Orders | Open the Razorpay order ID recorded in D1, or locate its receipt | Receipt and notes.ctrlseq_order_id equal the CS- ID. Order amount is USD 124.50. Open its payment and verify Captured and the payment ID |
| Formspree dashboard, form mljbqbjn, Submissions | Locate ctrlseq_order_id | Intake submission shows pending. The separate capture notification shows paid, provider IDs, USD 124.50 paid and USD 124.50 remaining |

Formspree paid notifications are triggered by verified captures through signed webhooks and customer verification/recovery. A scheduled Worker retries durable pending notifications independently of returning customers or remaining webhook retries. They use Formspree's configured email notifications and need no additional email service. Razorpay's native payment emails can also be enabled through the account's notification settings when available. Availability and delivery in Test Mode depend on the merchant account. Verify delivery in the dashboard and use the webhook-backed Formspree notification for the CTRLSEQ order ID.

This D1 query lists captured deposits for merchant use in the authenticated console.

```sql
SELECT id, razorpay_order_id, razorpay_payment_id, intake_email, payment_email,
       status, amount / 100.0 AS deposit_usd, currency,
       outstanding_balance / 100.0 AS balance_usd,
       datetime(created_at / 1000, 'unixepoch') AS created_utc,
       datetime(paid_at / 1000, 'unixepoch') AS capture_verified_utc,
       formspree_status, formspree_paid_status,
       datetime(formspree_paid_attempted_at / 1000, 'unixepoch') AS last_notification_attempt_utc
FROM orders WHERE status = 'paid' ORDER BY paid_at DESC;
```

Amounts in D1 are integer minor units. Before capture, outstanding_balance is 24900. After deposit capture it is 12450. paid_at records when this server first verified capture, in Unix milliseconds. The remaining balance is tracked for collection after delivery. Refunds, disputes and final-balance collection require merchant handling in Razorpay and accounting.

## Recovery and security

Order creation uses atomic D1 fixed-window counters before any intake insert, Formspree delivery or Razorpay creation. The defaults are 30 create requests per minute per network, five new submissions per hour per network, three new submissions per hour per normalized intake email, and 100 new submissions per hour globally. Email limits are abuse controls only. Payment ownership continues to use order IDs.

The network identity comes exclusively from Cloudflare's overwritten CF-Connecting-IP header. IPv6 addresses share a /64 bucket, including Cloudflare Pseudo IPv4 overwrite mode using its preserved CF-Connecting-IPv6 header. IPv4-mapped IPv6 shares the corresponding IPv4 bucket. X-Forwarded-For and X-Real-IP are ignored. A missing or malformed edge header on a public hostname fails closed. Local loopback development uses a loopback identity. IP and email keys are hashed with the server secret as a pepper. Old counters are removed by the scheduled recovery pass after 24 hours.

Rotating tokens cannot reset these limits. Existing submissions reuse their order without consuming new-submission quotas, while the create-request limit still applies. Status and verification can complete after new-order quotas are exhausted. HTTP 429 responses include Retry-After. Fixed windows allow bursts across boundaries. Shared networks can reach the per-network quota, and a distributed attacker can exhaust the global quota. Tune the defaults before higher-volume use and monitor denials. D1 unavailability blocks new creation. Edge protections remain useful against traffic and D1 request costs.

A browser-generated 256-bit capability identifies a submission. Only its SHA-256 hash is stored in D1. The capability stays in browser storage and POST bodies. Status responses contain order/payment summary data only. There is no customer-record listing or email-based lookup endpoint. Browser storage retains the answers and capability across reloads. Treat that device and its browser profile as private. Clearing browser storage or using a different device loses automatic recovery. Contact the merchant with the existing order ID before attempting a new order.

Answers become read-only once submitted so retries use the same intake and payment order. Rejected field validation allows correction. Failed or cancelled Checkout can be retried against the same Razorpay order. The browser also checks status on reload, focus and reconnection. A short polling window handles delayed capture. Confirmation requires server-verified captured status. Emails can differ because ownership uses the stored Razorpay order ID, receipt and notes.

Razorpay order creation is protected by an atomic D1 claim. If its response is lost, retries search Razorpay by the exact receipt and attach the matching order after validating amount, currency and notes. Capture webhooks can also recover this association. If no unique match exists, the row stays in creating and Checkout stays blocked.

For a stuck creating row, look up its CS- ID in D1 and inspect Razorpay orders by receipt. Reconcile a unique matching USD 124.50 order and its notes before attaching the provider ID and changing status to ready. If the provider confirms no order was created, a merchant may reset status to pending. Do this only after excluding a late or successful create. Never create a replacement while the provider outcome is uncertain.

Both capture events and repeated webhook delivery apply one conditional update. The stored payment ID is unique and the first paid timestamp is preserved. Payment API responses are fetched again to verify amount, USD currency, receipt, order ID, notes, paid order status and captured payment status. Checkout signatures use the stored order ID. Webhook HMAC verification covers the raw UTF-8 request body.

Payment confirmation is independent of email delivery. Verification and customer status/create recovery attempt pending paid notifications through Pages waitUntil. A failed paid Formspree notification on a webhook returns a non-success response so Razorpay can retry. The durable D1 row remains pending after failure, including when webhook retries expire.

The scheduled Worker processes up to 10 pending paid rows per run, oldest notification attempt first. Failures stay pending for later runs, without a retry-count cutoff. A failed row does not block the rest of a batch. The batch stays within Cloudflare's Free-plan D1 query and subrequest budgets. Each send uses a two-minute lease and a unique lease token. Concurrent callbacks, webhooks and scheduled runs share the same atomic claim. Sent notifications are skipped. Expired leases are reclaimed after crashes, and stale senders cannot acknowledge or release a newer claim.

Every paid payload includes the stable notification_id paid:<CTRLSEQ order ID>. D1 records one completed notification per order. Formspree provides no supported idempotency guarantee for this submission endpoint. If it accepts a send and the response or D1 acknowledgement is lost, a recovery send can produce a duplicate external message. Deduplicate merchant fulfillment by notification_id or the CS- order ID and confirm payment in D1/Razorpay. Exactly-once external delivery requires a receiver that honors idempotency keys.

Monitor pending notifications and the recovery Worker's invocation/error logs. If the Worker is temporarily unavailable, customer requests and webhook replays still attempt delivery. Once restored, the Worker drains the remaining pending rows. Both migrations must be applied to the shared database before deploying the updated Pages functions and Worker.

For local scheduled-handler validation, start a separate Wrangler process and trigger its local test endpoint. These commands use the same default local D1 persistence as Pages.

```sh
npx wrangler@4.170.0 dev --config wrangler.notifications.toml --test-scheduled --port 8790
curl 'http://127.0.0.1:8790/__scheduled'
```

Monitor webhook failures and old pending/creating rows. Formspree failures leave the intake safely in D1 and block the first Checkout until delivery succeeds. Client-supplied prices and emails never authorize a payment. Card data stays within Razorpay Checkout.

## Verification

Requires Node 24 for the built-in SQLite test adapter, the installed project dependencies, and Chromium for browser checks.

```sh
node --test tests/payments.test.mjs
npm run build
# Start Wrangler Pages locally in a separate terminal, then run:
node tests/intake-browser.mjs http://127.0.0.1:8788
```

The backend suite uses both SQL migrations and real SQLite with mocked Razorpay and Formspree HTTP responses. Regression coverage includes rotating tokens, forwarding-header spoofing, IPv6 rotation, distributed/global limits, concurrent quota enforcement, quota expiry, preservation of existing-order retries, webhook exhaustion, callback recovery, concurrent notification claims, expired leases, stale acknowledgements, stable notification IDs, and bounded recovery batches. The browser suite uses mocked Checkout and payment endpoints against the production site served by Wrangler. It exercises desktop and mobile layout, toggles, cancellation, failure, restored answers, pending capture, reconnect recovery and verified success. The browser runner uses isolated temporary profiles and disables Chromium's sandbox for compatibility with this Cloud container. Run it only against a trusted local build.

The build retains Vite's existing large-bundle warning. Wrangler also warns about the repository's existing catch-all _redirects rewrite. Local direct /intake requests pass through Pages' SPA fallback. Confirm direct navigation on the deployed Pages project.

## Official references

Implementation was checked against Razorpay's official Node SDK documentation and signature source, and Cloudflare's official documentation source.

- [Razorpay Orders API documentation source](https://github.com/razorpay/razorpay-node/blob/master/documents/order.md)
- [Razorpay Payments API documentation source](https://github.com/razorpay/razorpay-node/blob/master/documents/payment.md)
- [Razorpay signature verification source](https://github.com/razorpay/razorpay-node/blob/master/lib/utils/razorpay-utils.js)
- [Razorpay Standard Checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)
- [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/)
- [Cloudflare Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/)
- [Cloudflare D1 prepared statements](https://developers.cloudflare.com/d1/worker-api/prepared-statements/)
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

Direct documentation host access was blocked by this Cloud instance's enforced network policy during implementation. The official GitHub documentation sources were accessible. Merchant-account USD eligibility and current dashboard settings require validation with the configured test account.
