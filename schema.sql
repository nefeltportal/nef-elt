CREATE TABLE IF NOT EXISTS portal_state (
  key TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
