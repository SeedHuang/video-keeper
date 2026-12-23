export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS accounts (
  account_id    TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  session_id  TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  device_id   TEXT,
  token_hash  TEXT NOT NULL UNIQUE,
  issued_at   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  revoked_at  INTEGER,
  replaced_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_sessions_device
  ON sessions(account_id) WHERE device_id IS NOT NULL AND revoked_at IS NULL AND replaced_at IS NULL;
CREATE TABLE IF NOT EXISTS binds (
  bind_id     TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  device_id   TEXT NOT NULL,
  device_name TEXT NOT NULL,
  public_key  TEXT NOT NULL,
  bound_at    INTEGER NOT NULL,
  paused      INTEGER NOT NULL DEFAULT 0,
  UNIQUE(account_id, device_id)
);
CREATE TABLE IF NOT EXISTS grants (
  grant_id   TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  code       TEXT,
  nonce      TEXT NOT NULL,
  check_code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  voided_at  INTEGER,
  fail_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS login_failures (
  scope_key    TEXT PRIMARY KEY,
  fail_count   INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER
);
`
