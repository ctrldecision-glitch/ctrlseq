CREATE TABLE payment_rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0)
);
CREATE INDEX payment_rate_limits_expiry ON payment_rate_limits(window_start);

ALTER TABLE orders ADD COLUMN formspree_lease_token TEXT;
ALTER TABLE orders ADD COLUMN formspree_paid_lease_token TEXT;
ALTER TABLE orders ADD COLUMN formspree_paid_attempted_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX orders_pending_notifications
  ON orders(status, formspree_paid_status, formspree_paid_attempted_at);
