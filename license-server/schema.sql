-- Ghost Proxifier License Server -- Cloudflare D1 Schema (Plan A: Offline Pre-Signed Pool)
-- Apply locally:  wrangler d1 execute ghost-licenses --local  --file=schema.sql
-- Apply remotely: wrangler d1 execute ghost-licenses --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS license_pool (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_id TEXT NOT NULL UNIQUE,
  plugin_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  expires_at INTEGER NOT NULL,        -- UTC epoch seconds (matches signed payload expiresAt)
  license_block TEXT NOT NULL,        -- Offline ECDSA P-256 signed base64url(payload).base64url(sig)
  status TEXT NOT NULL DEFAULT 'unused', -- 'unused' | 'assigned'
  assigned_order_id TEXT,
  assigned_at INTEGER,                -- UTC epoch seconds
  created_at INTEGER NOT NULL         -- UTC epoch seconds
);

CREATE INDEX IF NOT EXISTS idx_pool_pick
  ON license_pool (plugin_id, tier, status, expires_at, id);

CREATE INDEX IF NOT EXISTS idx_pool_order
  ON license_pool (assigned_order_id);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,          -- Mianbaoduo orderid
  out_order_id TEXT,                  -- Payment channel / external order id (optional)
  product_url_key TEXT NOT NULL,      -- Mianbaoduo urlkey (e.g. YZaXk5ZpZw==)
  plugin_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  license_id TEXT NOT NULL,
  license_block TEXT NOT NULL,
  expires_at INTEGER NOT NULL,        -- UTC epoch seconds
  source TEXT NOT NULL,               -- 'webhook' | 'claim'
  created_at INTEGER NOT NULL         -- UTC epoch seconds
);

CREATE INDEX IF NOT EXISTS idx_orders_out_id
  ON orders (out_order_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  ip TEXT NOT NULL,
  window_min INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (ip, window_min)
);
