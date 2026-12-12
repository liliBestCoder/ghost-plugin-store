-- A single voucher has one license ID. Its first successful claim pins the day.
CREATE TABLE IF NOT EXISTS vouchers (
  token_hash TEXT PRIMARY KEY,
  license_id TEXT NOT NULL UNIQUE,
  plugin_id TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('month','quarter','year')),
  first_day INTEGER NOT NULL,
  last_day INTEGER NOT NULL CHECK(last_day >= first_day),
  sealed TEXT NOT NULL,
  claimed_at INTEGER
);
CREATE TABLE IF NOT EXISTS rate_limits (
  ip TEXT NOT NULL,
  window_min INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY(ip, window_min)
);
