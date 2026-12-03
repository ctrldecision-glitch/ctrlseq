CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  access_hash TEXT NOT NULL UNIQUE,
  intake_json TEXT NOT NULL,
  intake_email TEXT NOT NULL,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  payment_email TEXT,
  amount INTEGER NOT NULL DEFAULT 12450 CHECK (amount = 12450),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  total INTEGER NOT NULL DEFAULT 24900 CHECK (total = 24900),
  outstanding_balance INTEGER NOT NULL DEFAULT 24900,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'creating', 'ready', 'paid')),
  formspree_status TEXT NOT NULL DEFAULT 'pending',
  formspree_lease_until INTEGER NOT NULL DEFAULT 0,
  formspree_paid_status TEXT NOT NULL DEFAULT 'pending',
  formspree_paid_lease_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);
CREATE INDEX orders_status ON orders(status, created_at);
