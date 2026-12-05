# CTRLSEQ PayPal Sandbox payments

PayPal Checkout is the sole active provider. The existing button opens PayPal's hosted approval page, using the official Orders v2 API. Approval alone is never payment confirmation. The server captures and independently verifies the completed payment before showing success. Total: USD 249.00. Deposit: USD 124.50. Remaining after delivery: USD 124.50.

The API host is hardcoded to `https://api-m.sandbox.paypal.com`; approval redirects accept only `https://www.sandbox.paypal.com`. There is no live-mode environment switch. Live credentials cannot authenticate against the Sandbox API. Enabling live payments requires a separately authorized code change. No credentials, access tokens, card details or provider error bodies are logged or returned to the browser.

## Guest debit and credit card checkout

Order creation requests `payment_source.paypal.experience_context.landing_page = "GUEST_CHECKOUT"`, a supported value in PayPal's current Orders v2 specification. This asks the existing hosted PayPal checkout to present guest checkout where eligible. It is a preference, not a guarantee of card-first presentation or account-free payment for every buyer. PayPal may require login or account creation based on buyer location, cookies/history, credit assessment and other risk checks. Card authentication and billing details may still be required. CTRLSEQ does not collect card details.

The merchant remains the configured Indian business and the deposit remains USD 124.50 for a USD 249.00 service. PayPal's India Help Center documents guest checkout and these account requirements. It does not confirm that this particular merchant account or every international buyer is eligible. Use the **Sandbox Business merchant associated with this app**, not the Sandbox Personal buyer, for checkout preferences and testing. Real business verification requirements are separate:

1. Confirm the merchant email address. In the merchant's PayPal account, open **Account Settings → Website payments → Website preferences → Update**, then set **PayPal account optional → On** if available. PayPal's wording or menu location can vary by account. If this setting is absent or guest cards remain unavailable, ask PayPal Merchant Technical Support to confirm hosted guest-checkout eligibility for this Indian merchant receiving international USD service payments. The API cannot override a missing entitlement or a risk decision.
2. For the **real Indian Business account**, check international receiving readiness. PayPal India lists identity/KYC confirmation, verified PAN, linked Indian bank account, purpose code and business information. The merchant reported business/bank verification complete; verify the remaining receiving settings rather than assuming bank verification covers everything. These are real-account prerequisites, not a request to submit real KYC documents to Sandbox. CTRLSEQ remains connected only to Sandbox.
3. Under **Account Settings → Payment preferences**, check how payments in currencies the account does not hold are handled. Confirm USD payments are accepted/converted as appropriate for the Indian account, rather than held for manual acceptance. The checkout must continue to require a completed capture; never treat a pending payment as paid. This does not promise USD settlement to an Indian bank account.
4. After deploying this change, use a fresh private browser session on desktop/mobile, signed out of PayPal. Start a fresh Sandbox intake and check whether PayPal offers **Pay with Debit or Credit Card** or an equivalent guest flow. Use only PayPal's official Sandbox test card details with an international test buyer/billing country. Complete one eligible guest payment and verify the same CS ID, merchant, USD 124.50 completed capture, USD 124.50 balance and paid notification in PayPal/D1/Formspree. Also test cancellation and browser Back. Sandbox presentation is not evidence of live account eligibility; live remains disabled.

The help article's `SOLUTIONTYPE=Sole` instruction belongs to the legacy `SetExpressCheckout` API, not Orders v2, so it is not sent here. No PayPal JavaScript SDK, `enable-funding` parameter, direct-card payment source, additional gateway, vaulting or automatic payment is introduced. `PAY_NOW`, `NO_SHIPPING`, exact merchant/amount checks, return/cancel URLs and idempotency keys are retained. Existing prepared provider orders are reused, not replaced to obtain a different presentation. Guest payments do not need a PayPal account ID or a matching intake/payment email to be verified.

PayPal's current Expanded Checkout eligibility table lists 37 merchant countries and does **not** list India. Consequently, direct/embedded card fields are not substituted for this merchant's hosted Checkout. Any separate card product requires its own explicit regional eligibility and merchant approval; guest checkout support does not establish that eligibility.

This preference adds no API request, database query, dependency, schema change or visible CTRLSEQ UI change. No new Cloudflare variable, binding, webhook event or webhook registration is needed. A Pages Functions deployment is required to send it; merchant dashboard settings are separate and are not changed by deploying code. Automated tests mock provider responses and cannot establish account-level guest availability or real card acceptance.

Official sources checked for this change:

- [PayPal India: guest checkout requirements and account-optional setting](https://www.paypal.com/in/cshelp/article/how-do-i-accept-cards-with-checkout-using-the-guest-checkout-option--help307).
- [PayPal India: receiving payments and identity requirements](https://www.paypal.com/in/cshelp/article/how-do-i-receive-payments-through-paypal-help667).
- [Orders v2 official specification, reviewed revision](https://github.com/paypal/paypal-rest-api-specifications/blob/90e8041ffe02d80c452d2b476bedd59a8d219bdc/openapi/checkout_orders_v2.json), schema `paypal_wallet_experience_context` and its `landing_page` enumeration.
- [PayPal Expanded Checkout country eligibility](https://developer.paypal.com/expanded/eligibility).
- [PayPal currency codes and Payment Receiving Preferences](https://developer.paypal.com/reference/currency-codes).

## Production configuration

Cloudflare Pages project: `ctrlseq`. Production D1 binding: `DB`, database `ctrlseq-orders`, UUID `e6ddc947-6eca-4170-89cf-8832a3e511e4`. Keep preview deployments isolated with a separate database, Worker and Sandbox app. Production redirects are intentionally fixed to `https://ctrlseq.com/intake`; use a separate reviewed configuration for other domains.

| Variable | Type / value |
| --- | --- |
| `PAYPAL_CLIENT_ID` | Encrypted Pages Production secret, from the dedicated CTRLSEQ **Sandbox** app. Already configured by the merchant. |
| `PAYPAL_CLIENT_SECRET` | Encrypted Pages Production secret, from the same Sandbox app. Already configured by the merchant. |
| `PAYPAL_MERCHANT_ID` | Non-secret Wrangler variable, already set to `FESCZ97LPB4QE`, the Sandbox Business account attached to that app. |
| `PAYPAL_WEBHOOK_ID` | Encrypted Pages Production secret containing the webhook **ID** created in that same Sandbox app. This is not a signing secret. |
| `PAYPAL_RECONCILED_LEGACY_ORDER` | Optional non-secret Wrangler setting for the single merchant-reviewed failed-only Sandbox handoff below. Already included for that exact order; not accepted from customer requests. |

Do not use `VITE_*` variables for credentials. Keep the existing Razorpay secrets and historical records; the active checkout does not read or use those credentials. No PayPal credential is needed by the scheduled notification Worker, which has only the same `DB` binding.

### Remaining configuration sequence

1. Apply **only** `0003_paypal_checkout.sql` to Production D1 using the procedure below. The merchant has already applied `0001_orders.sql` and `0002_abuse_and_notification_recovery.sql`; do not rerun them. Never point preview migrations at Production.
2. Deploy the verified main branch to Pages. The endpoint may be deployed before the webhook is registered. Missing migration or missing PayPal configuration fails closed, without creating a payment. Deployment does not apply remote D1 migrations automatically.
3. In [PayPal Developer Dashboard](https://developer.paypal.com/dashboard/applications/sandbox), choose **Sandbox**, open the dedicated CTRLSEQ merchant app, then its Webhooks section. Add the exact HTTPS URL:

   `https://ctrlseq.com/api/payments/paypal/webhook`

   Select these two active events, exactly:

   - `CHECKOUT.ORDER.APPROVED`
   - `PAYMENT.CAPTURE.COMPLETED`

   The first event lets the server capture even if the buyer never returns. The second recovers capture confirmation. Simulator payloads are not evidence of a payment and cannot mark an order paid without canonical API verification. Exempt this webhook route from browser challenges; unsigned requests must still be rejected. PayPal registers the URL through its dashboard/API; there is no GET challenge implemented or required by this integration. Registering after deployment makes delivery testing possible immediately.
4. Copy the created Sandbox webhook's ID into the encrypted Pages Production secret `PAYPAL_WEBHOOK_ID`. Keep both API secrets associated with the same Sandbox app. Redeploy Pages to make secret updates effective. The configuration guard requires all four variables before accepting new orders.
5. Deploy or update the existing recovery Worker from this repository with the command below. Confirm its Cron Trigger is `*/5 * * * *` (every five minutes, UTC) and its `DB` binding points to the exact same database. It has no public HTTP endpoint. Allow up to 15 minutes for a new Cron Trigger to propagate; inspect a scheduled invocation in Cloudflare Workers logs.
6. Formspree: open form `mljbqbjn`, configure its email notification recipients, and verify intake and paid submissions arrive. They share `ctrlseq_order_id`; paid submissions include `notification_id=paid:<CS-ID>`, `payment_provider=paypal`, both provider IDs, USD 124.50 paid and USD 124.50 outstanding. These are the supported merchant email notifications. PayPal Sandbox account notifications can be inspected in Developer Dashboard under Testing Tools / Sandbox Notifications; Sandbox messages are not dependable real-inbox delivery.
7. Use a **separate Sandbox Personal buyer account**, not the merchant account, to complete one payment at `https://ctrlseq.com/intake`. Check the Sandbox transaction, D1 and Formspree against the same CS order ID. Test cancellation, a failed/declined payment, differing buyer/intake emails, refresh and a disconnected return. Inspect webhook delivery history and resend a completed event to confirm no second charge or paid notification. This account-level acceptance test requires the merchant's Sandbox setup and has not been replaced by the mocked automated tests.

The old Razorpay routes `/api/payments/webhook` and `/api/payments/verify` return HTTP 410. Disable the old Razorpay webhook delivery in its Test Mode dashboard after transition to avoid pointless retries. Do not delete its credentials or history. Unreviewed Razorpay orders require merchant reconciliation before any new PayPal order is attempted. The narrowly reviewed Sandbox handoff below is the only exception; no historical row is converted or deleted.

## Reviewed Sandbox checkout handoff

The original browser key `ctrlseq-intake-payment-v1` survived the provider switch. Its private capability still matched the historical Razorpay row, so Checkout returned the merchant-review error before any PayPal API request. Clearing browser storage or relabeling the historical row is not the recovery mechanism.

The merchant verified this specific order in Razorpay Test Mode: `order_U7XgAJxk9vcSJJ` was **Attempted**, USD 124.50 total, USD 0.00 paid, with exactly one **Failed** payment and no authorized, captured or pending payments. This is merchant-supplied reconciliation evidence, not an automated Razorpay API check. Its reviewed pair is recorded in the server-only Wrangler setting:

```text
PAYPAL_RECONCILED_LEGACY_ORDER=CS-5d866eea0aa04a56ac8dbdf8ee2a7ced:order_U7XgAJxk9vcSJJ
```

On the next authenticated `create` request with the same saved answers, the server can create exactly one separate PayPal Sandbox successor:

| Historical record, preserved unchanged | PayPal successor |
| --- | --- |
| `CS-5d866eea0aa04a56ac8dbdf8ee2a7ced` | `CS-PP-5d866eea0aa04a56ac8dbdf8ee2a7ced` |

The successor has its own provider-scoped capability hash, creation timestamp and PayPal IDs. Its deterministic CS ID and unique hash make concurrent retries resolve to the same row and PayPal request key. It consumes the normal new-order quotas; later retries reuse it. Paid, ambiguous, mismatched, partially paid or unreviewed legacy rows cannot use this exception. New recorded payment evidence on the legacy row blocks an unpaid successor's capture. Existing PayPal merchant, amount, currency, ownership, completed-capture checks and notification fencing remain mandatory.

Formspree receives the successor CS ID and `previous_ctrlseq_order_id` linking to the historical intake. PayPal's invoice/custom/reference IDs all use the successor CS ID. A stale browser status request can recover that successor using the original private capability even if the creation reply was lost. Capture still requires the successor's exact CS ID and stored PayPal order ID. Existing successful PayPal sessions are not reset. No new database migration, secret, browser-storage reset, UI change or Razorpay customer checkout is required.

Reload `/intake` in the same browser and retry the existing button. Answers stay saved. Once a successor exists, it remains recoverable if this one-time Wrangler exception is removed. Do not generalize the setting to other orders without verifying their provider-side payment state. This reviewed Sandbox exception is not a procedure for migrating unresolved live payments.

To check both records in authenticated D1 Console:

```sql
SELECT id, payment_provider, status, razorpay_order_id, razorpay_payment_id,
       paypal_order_id, paypal_capture_id, amount, currency, outstanding_balance,
       created_at, paid_at, formspree_status, formspree_paid_status
FROM orders
WHERE id IN (
  'CS-5d866eea0aa04a56ac8dbdf8ee2a7ced',
  'CS-PP-5d866eea0aa04a56ac8dbdf8ee2a7ced'
);
```

## Apply the new migration safely

On an authenticated machine, the preferred procedure is:

```sh
npx wrangler@4.170.0 d1 migrations list ctrlseq-orders --remote
npx wrangler@4.170.0 d1 migrations apply ctrlseq-orders --remote
```

Confirm the list shows only `0003_paypal_checkout.sql` pending. Wrangler executes and records pending migrations itself. Do **not** also execute the SQL below if Wrangler already applied it.

For the Cloudflare dashboard: Storage & databases → D1 → `ctrlseq-orders` → Console. Inspect tracking first:

```sql
SELECT name, applied_at FROM d1_migrations ORDER BY id;
PRAGMA table_info(orders);
SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'orders_paypal_%';
```

Proceed only when `0001_orders.sql` and `0002_abuse_and_notification_recovery.sql` are tracked, `0003_paypal_checkout.sql` is absent, and **none** of the PayPal columns/indexes below exist. Execute the following statements once, in order. The migration adds columns and indexes; it does not delete or overwrite orders. Existing records default to `payment_provider=razorpay`; new checkout inserts explicitly use `paypal` and `sandbox`.

```sql
-- Preserve every existing Razorpay record. Only new orders select PayPal.
ALTER TABLE orders ADD COLUMN payment_provider TEXT NOT NULL DEFAULT 'razorpay' CHECK (payment_provider IN ('razorpay', 'paypal'));
ALTER TABLE orders ADD COLUMN paypal_environment TEXT CHECK (paypal_environment IS NULL OR paypal_environment = 'sandbox');
ALTER TABLE orders ADD COLUMN paypal_order_id TEXT;
ALTER TABLE orders ADD COLUMN paypal_capture_id TEXT;
ALTER TABLE orders ADD COLUMN paypal_payer_id TEXT;
ALTER TABLE orders ADD COLUMN paypal_merchant_id TEXT;
ALTER TABLE orders ADD COLUMN paypal_approval_url TEXT;
ALTER TABLE orders ADD COLUMN paypal_create_attempted_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN paypal_create_lease_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN paypal_create_lease_token TEXT;
ALTER TABLE orders ADD COLUMN paypal_capture_attempted_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN paypal_capture_lease_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN paypal_capture_lease_token TEXT;
CREATE UNIQUE INDEX orders_paypal_order ON orders(paypal_order_id);
CREATE UNIQUE INDEX orders_paypal_capture ON orders(paypal_capture_id);

```

After every statement has succeeded, verify the 13 new columns and two indexes using the inspection queries above, then record the migration **once**:

```sql
INSERT INTO d1_migrations (name)
SELECT '0003_paypal_checkout.sql'
WHERE NOT EXISTS (
  SELECT 1 FROM d1_migrations WHERE name = '0003_paypal_checkout.sql'
);
SELECT name, applied_at FROM d1_migrations ORDER BY id;
```

This keeps later Wrangler deployments from reapplying the SQL. If all columns/indexes already exist but tracking is missing, first compare their definitions to the migration, then insert only the tracking row. If a dashboard execution fails partway through, inspect `PRAGMA table_info(orders)` and `sqlite_master`, execute only the missing statements in order, and record completion only after the full schema matches. Do not blindly rerun `ALTER TABLE`, reset migration tracking, drop tables or delete historical rows. Keep the first two migration files and their tracking entries unchanged.

## Deploy and local verification

Run these on a machine securely authenticated to Cloudflare; never paste API tokens or secrets into chat or commit them:

```sh
npm ci
node --test tests/payments.test.mjs
npm run build
# Pages normally deploys through the existing Git integration on main.
# Alternative, from repository root (includes functions/):
npx wrangler@4.170.0 pages deploy dist --project-name ctrlseq
# Shared D1 notification recovery, not a second payment service:
npx wrangler@4.170.0 deploy --config wrangler.notifications.toml
```

For local testing, put Sandbox values in ignored `.dev.vars` with the same variable names. Never copy Production customer records locally. Vite alone serves the frontend; Functions require Pages/Wrangler.

```sh
npx wrangler@4.170.0 d1 migrations apply ctrlseq-orders --local
npm run build
npx wrangler@4.170.0 pages dev dist --port 8788
# Separate terminal, mocked hosted Checkout and payment APIs:
node tests/intake-browser.mjs http://127.0.0.1:8788
# Separate terminal, local scheduled handler:
npx wrangler@4.170.0 dev --config wrangler.notifications.toml --test-scheduled --port 8790
# Trigger local recovery, not a production payment:
curl 'http://127.0.0.1:8790/__scheduled'
```

## Merchant lookup

| Location | Match / check |
| --- | --- |
| PayPal Developer Dashboard → Sandbox → merchant account / Sandbox transaction activity | Open the PayPal order/capture IDs saved in D1. Invoice ID is the CS order ID; purchase-unit `reference_id` and `custom_id` also hold it. Confirm USD 124.50 and completed capture, recipient merchant `FESCZ97LPB4QE`. |
| Cloudflare → D1 → `ctrlseq-orders` → Console | Authoritative local status, provider, CS order ID, provider IDs, both emails, amount, currency, outstanding balance, timestamps and notification delivery. |
| Formspree → form `mljbqbjn` → Submissions | Match `ctrlseq_order_id`, then `payment_status=paid`, `amount_paid=124.50`, `outstanding_balance=124.50`, and PayPal order/capture IDs. A pending intake is not proof of payment. |
| Cloudflare → Workers → `ctrlseq-notification-recovery` → Observability / Cron Triggers | Confirm scheduled execution, examine bounded recovery counts/errors, and check durable notification status in D1. No customer details or credentials are logged by the Worker. |

Use the authenticated D1 Console, never a public record endpoint:

```sql
SELECT id, payment_provider, paypal_environment, paypal_order_id, paypal_capture_id,
       paypal_merchant_id, paypal_payer_id, razorpay_order_id, razorpay_payment_id,
       intake_email, payment_email, status, amount / 100.0 AS deposit_usd, currency,
       outstanding_balance / 100.0 AS balance_usd,
       datetime(created_at / 1000, 'unixepoch') AS created_utc,
       datetime(paid_at / 1000, 'unixepoch') AS capture_verified_utc,
       formspree_status, formspree_paid_status,
       datetime(formspree_paid_attempted_at / 1000, 'unixepoch') AS notification_attempt_utc
FROM orders ORDER BY created_at DESC LIMIT 100;
```

Amounts in D1 are integer minor units. Before capture `outstanding_balance=24900`; after the deposit `12450`. `paid_at` is the first server verification timestamp, Unix milliseconds. Refunds, disputes and final-balance collection remain manual merchant/accounting tasks; the integration does not collect the second installment or automatically adjust balances for refunds. Keep a customer-data retention policy and restrict dashboard/database access.

## Security, retries and recovery

Ownership never depends on matching emails. The browser uses a random 256-bit capability in local storage and POST bodies; only its SHA-256 hash is stored in D1. The server creates the PayPal order with stored amount/currency, CS invoice/custom/reference IDs and expected Sandbox payee. It validates the canonical order and a separately fetched capture: stored PayPal order ID, exactly one purchase unit/capture, merchant, USD 124.50, `intent=CAPTURE`, order/capture `COMPLETED`, `final_capture=true`, and the capture's related order ID. Pending, failed, partial, refunded or mismatched payments do not mark a fresh order paid. Client callbacks and webhook payloads alone cannot authorize payment. Card details stay on PayPal.

Webhook processing reads a bounded original UTF-8 body and forwards its parsed event plus PayPal's transmission headers, certificate URL and configured webhook ID to the **authenticated Sandbox** `/v1/notifications/verify-webhook-signature` API. Only `verification_status=SUCCESS` is accepted. Missing headers, malformed/non-Sandbox certificate URLs and failed verification are rejected. The server never downloads arbitrary certificate URLs. Replays are safe: unique order/capture indexes, conditional paid updates and preserved first timestamps prevent duplicate accounting; all notifications share the same fenced claim.

Create and capture each have their own stable `PayPal-Request-Id` derived from the CS ID, two-minute D1 leases and first-attempt timestamps. Concurrent requests reuse the same provider order and capture key. After a lost create reply, retries repeat the same payload/key; a signed webhook can recover an existing ambiguous association from canonical ownership metadata. A lost capture reply triggers canonical API reads before confirmation. A pending capture is not recaptured. The code stops new ambiguous create/capture POSTs after **five hours**, safely inside PayPal's documented default six-hour idempotency retention. Completed captures can still be reconciled after that cutoff. Never reset attempt timestamps, generate replacement keys or change a stuck order to a fresh provider while its outcome is uncertain. Investigate the CS invoice ID in PayPal before making a merchant correction.

Intake answers remain saved and read-only after submission. Cancellation, approval return, refresh, focus and reconnection all reuse the stored order. A persisted page restored with Browser Back releases the outgoing checkout busy state so the same order can be retried. The browser removes PayPal return query parameters and never treats them as payment proof. Clearing local storage, changing devices or losing the capability removes automatic customer recovery; contact CTRLSEQ with the CS order ID before starting a replacement. Unreviewed old Razorpay sessions stay blocked for merchant review. The explicitly reconciled Sandbox order can use the separate successor described above. Historical paid Razorpay rows and their notification recovery remain intact.

Atomic D1 fixed-window abuse limits are unchanged: 30 create requests/minute/network, five new orders/hour/network, three new orders/hour/normalized intake email and 100 new orders/hour globally. Token rotation and spoofed forwarding headers cannot bypass them. Network identity uses only Cloudflare-overwritten `CF-Connecting-IP`, with IPv6 /64 aggregation, IPv4-mapped normalization and preserved `CF-Connecting-IPv6` for Pseudo IPv4. Missing/malformed public edge identity fails closed. Keys are peppered hashes; changing the provider secret resets network/email hash buckets once, but the global quota remains. Existing-order retries do not consume new-order quotas; status/capture can finish when creation quotas are exhausted. Fixed windows permit boundary bursts; shared networks and distributed attacks can exhaust quotas. Optional Cloudflare edge rate limits can reduce request costs without changing payment authorization. Never challenge webhook delivery.

The intake and CS ID are committed to D1 first. Formspree delivery and PayPal order preparation then run concurrently, and both must succeed before an approval URL is returned. Intake delivery failure retains the answers and prepared PayPal order in D1 and blocks redirect until a retry delivers the notification; the same provider order is reused. This optimization does not depend on the scheduled Worker being deployed, and it does not move intake delivery to an unreliable background task. Verified payment does not depend on email delivery: Pages `waitUntil` and webhooks attempt paid delivery; webhook delivery failures return non-success so PayPal can retry. A durable scheduled Worker processes ten pending paid notifications per run, oldest attempt first, reclaims expired leases and retries failures without a cutoff. Atomic two-minute claims and unique tokens stop concurrent or stale processors from acknowledging another claim. Sent notifications are skipped. This works after webhook retries expire and without a returning customer, provided the recovery Worker is actually deployed and its Cron Trigger is active.

Each paid submission has stable `notification_id=paid:<CS-ID>`. D1 tracks one completed delivery. Formspree's submission endpoint has no supported idempotency guarantee: a send accepted just before a lost response or D1 acknowledgment can produce a duplicate external message on retry. Deduplicate fulfillment by CS ID / notification ID and confirm payment in D1/PayPal. Exactly-once external email delivery cannot be guaranteed by this architecture. Recovery logs include only batch counts; monitor failed runs and old pending notifications.

## Checkout latency

Payment responses include a `Server-Timing` header containing aggregate durations and call counts only: D1, PayPal authentication/create/read/capture/verification, Formspree and total request processing. It includes no secrets, customer answers, provider response bodies or order identifiers. The checkout total is wall time; parallel operation durations can overlap and should not be added to estimate that total.

A fresh create uses PayPal's authenticated `Prefer: return=representation` response when it contains the complete order. All existing merchant, ownership, invoice/custom/reference ID, amount and currency checks run before its approval URL is accepted. Sparse responses fall back to a canonical GET. Replayed create requests always re-read canonical state because an idempotent response can be stale. Unapproved fresh orders do not need a second immediate read. Approval/capture/recovery still perform independent server verification before marking an order paid.

D1 capability lookup selects the active provider-scoped row and legacy fallback in one indexed query. Inserts and attachments use `RETURNING` to avoid redundant reads while retaining unique keys, claims and concurrent-paid-row protection. OAuth bearer tokens may be reused in server isolate memory for at most four minutes, scoped to a hash of the current credentials and expiring at least 60 seconds before PayPal's token expiry. Credential changes or a provider 401 invalidate reuse. No cache infrastructure or database schema change is required. Cache misses and isolate eviction remain safe. A 401 does not automatically replay a payment mutation.

For production timing, use a clearly marked Sandbox intake only with permission to create the test record and send the normal Formspree notification. Measure the actual button click to the browser's outgoing Sandbox PayPal navigation, and stop before approval. Record fresh-order and same-order retry results separately; do not mistake mocked timings for production measurements or the redirect for PayPal page completion. Avoid repeatedly creating new orders to benchmark; normal creation quotas still apply.

## D1 checkout critical path and placement

A normal fresh checkout now uses four D1 network round trips (seven SQL statements):

1. Atomically enforce the create-request network limit.
2. Find the current order or historical fallback in one indexed lookup.
3. Execute one D1 transaction containing the three new-order quota reservations and the intake insert with both preparation leases already claimed.
4. After independent PayPal/Formspree work finishes, one fenced update saves the provider association, acknowledges successful intake delivery and releases both owned leases.

The quota batch intentionally rejects an exhausted bucket using the existing `payment_rate_limits.count > 0` CHECK constraint. Cloudflare D1 rolls the entire batch back on that constraint failure. The API maps only that known failure to HTTP 429 with Retry-After; other database failures remain closed. A denied network/email bucket cannot drain the global bucket, and no order or external operation is created after a denied batch. Existing-order retries retain their original leases, CAS guards and idempotency horizon. The schema and quota values have not changed.

The final update checks both private lease tokens. It cannot acknowledge or release a newer sender's claim, overwrite a captured order's paid status, or associate a conflicting provider ID. Successful Formspree delivery is still required before redirect. A failed provider response or notification leaves the intake, attempt timestamp and recoverable state durable. As before, a send accepted immediately before a lost database acknowledgment may cause a duplicate external message; deduplicate fulfillment by notification ID.

`wrangler.toml` enables `placement.mode = "smart"` for Pages Functions. `_routes.json` includes only `/api/payments/*`, so static pages/assets remain globally served. This asks Cloudflare to run the API near its backend infrastructure; it does not move or recreate D1. Placement learns from traffic and may need approximately 20–30 Function requests and several minutes to take effect. Unknown-capability status probes can supply this traffic without creating orders or calling payment providers.

Server-Timing now includes D1's reported SQL duration, served database region and primary-instance indication when available. `ingress_*` labels identify the incoming edge, not necessarily the execution location. Cloudflare's `cf-placement` response header identifies actual placement. Compare SQL execution time with D1 wall time to identify network/cross-region overhead. No credentials, customer answers or private record identifiers are emitted. Database metadata is evidence of the serving region; it is not an invented location hint.

The target is under 1.5 seconds for typical fresh API requests, not a guarantee that external services finish within that time. Slow PayPal Sandbox or Formspree responses remain in the totals and must not be discarded. Sampling must respect all existing creation quotas; use multiple fresh samples, label the ingress/placement, and do not confuse same-order retries with fresh orders. A different client region needs its own validation.

Official Cloudflare references: [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch), [D1 result metadata](https://developers.cloudflare.com/d1/worker-api/return-object/), [Pages Smart Placement](https://developers.cloudflare.com/pages/functions/smart-placement/), [placement diagnostics](https://developers.cloudflare.com/workers/configuration/placement/). The official Cloudflare documentation source on GitHub was consulted because direct documentation requests were blocked by this environment.

## Automated verification and limits

Requires Node 24, project dependencies and Chromium. The backend suite applies all three real migrations to SQLite and mocks only external HTTP services. It covers amount/currency/merchant/ownership validation, capability/origin enforcement, signature verification failure, pending/failed captures, duplicate and reordered events, request-id replay, idempotency expiry, historical migration preservation, concurrent leases, rate-limit bypass attempts and notification recovery/fencing. Browser tests mock hosted Sandbox approval and API responses, cover 320/390/768/1440px, and exercise cancellation, failure, saved answers, pending capture, return and reconnect. Isolated Chromium profiles use `--no-sandbox` only for this trusted Cloud test container; no TLS trust changes or certificate bypasses are used.

Automated mocks do not prove the merchant account's API permissions, the real webhook registration, USD availability or actual buyer funding. Complete the account-level Sandbox transaction in the checklist. A missing migration/configuration intentionally leaves production checkout unavailable. The existing Vite large-chunk warning and Pages catch-all rewrite warning are unchanged by this payment work.

## Official references

Implementation uses PayPal's official APIs and OpenAPI specifications, without an SDK dependency:

- [PayPal Orders v2 API](https://developer.paypal.com/docs/api/orders/v2/)
- [Official Orders v2 specification](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/checkout_orders_v2.json)
- [Official Payments v2 specification](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/payments_payment_v2.json)
- [Official webhook signature verification specification](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/notifications_webhooks_v1.json)
- [PayPal REST authentication](https://developer.paypal.com/api/rest/authentication/)
- [PayPal API idempotency](https://developer.paypal.com/api/rest/reference/idempotency/)
- [Cloudflare Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/)
- [Cloudflare D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)
- [Cloudflare D1 prepared statements](https://developers.cloudflare.com/d1/worker-api/prepared-statements/)
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

The PayPal developer documentation host was blocked by this Cloud instance's network policy; the official PayPal specifications on GitHub were accessible and consulted directly.
