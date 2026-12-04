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
