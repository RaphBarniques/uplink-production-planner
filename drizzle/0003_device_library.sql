CREATE TABLE IF NOT EXISTS device_library (
  owner_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  document TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
