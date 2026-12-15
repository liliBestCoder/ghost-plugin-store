CREATE TABLE IF NOT EXISTS reviews (
  ticket TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','rejected','approved')),
  decision INTEGER,
  note TEXT,
  seq INTEGER UNIQUE,
  parent_hash TEXT,
  document TEXT,
  signature TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS review_pending ON reviews(json_extract(snapshot,'$.id')) WHERE status='pending';
CREATE TABLE IF NOT EXISTS batches (
  batch TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  tier TEXT NOT NULL,
  qty INTEGER NOT NULL
);
-- An absent mapping denotes a historical PAT batch.
CREATE TABLE IF NOT EXISTS batch_products (
  batch TEXT PRIMARY KEY REFERENCES batches(batch),
  plugin_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS operations_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS log_review AFTER INSERT ON reviews
 BEGIN INSERT INTO operations_log(at,action,detail) VALUES(NEW.created,'review',json_extract(NEW.snapshot,'$.id')||' · '||NEW.ticket); END;
CREATE TRIGGER IF NOT EXISTS log_decision AFTER UPDATE OF status ON reviews
 BEGIN INSERT INTO operations_log(at,action,detail) VALUES(NEW.decision,NEW.status,json_extract(NEW.snapshot,'$.id')||' · '||NEW.ticket); END;
CREATE TRIGGER IF NOT EXISTS log_batch AFTER INSERT ON batches
 BEGIN INSERT INTO operations_log(at,action,detail) VALUES(NEW.created,'batch',NEW.tier||' × '||NEW.qty||' · '||NEW.batch); END;
