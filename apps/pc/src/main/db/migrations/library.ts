import type { MigrationChain } from './base.ts'

/** library.db：资源索引；四表照 servcies/pc/library/index.md 第九节 */
const SCHEMA_LIBRARY_V1 = `
CREATE TABLE IF NOT EXISTS library_file (
  id           TEXT PRIMARY KEY,
  path         TEXT NOT NULL UNIQUE,
  kind         TEXT NOT NULL,
  format       TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL,
  mtime        INTEGER NOT NULL,
  hash         TEXT,
  probe_state  TEXT NOT NULL DEFAULT 'pending',
  probe_json   TEXT,
  state        TEXT NOT NULL DEFAULT 'usable',
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lfile_kind ON library_file(kind, probe_state);

CREATE TABLE IF NOT EXISTS library_ip (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,
  content_type TEXT,
  title        TEXT NOT NULL,
  year         INTEGER,
  shard        TEXT NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lip_kind ON library_ip(kind, updated_at DESC);

CREATE TABLE IF NOT EXISTS library_binding (
  material_id TEXT PRIMARY KEY,
  ip_id       TEXT NOT NULL,
  role        TEXT NOT NULL,
  ord         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_lbind_ip ON library_binding(ip_id, role);

CREATE TABLE IF NOT EXISTS library_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO library_meta (key, value) VALUES ('schemaVersion', '1');
`

/** 人物维度：演员 / 导演 / 角色 / 作者 / 歌手（声优）都挂在这两张表上 */
const SCHEMA_LIBRARY_V3 = `
CREATE TABLE IF NOT EXISTS library_person (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  is_character INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lperson_name ON library_person(name);

CREATE TABLE IF NOT EXISTS library_credit (
  ip_id     TEXT NOT NULL,
  person_id TEXT NOT NULL,
  role      TEXT NOT NULL,
  ord       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_id, person_id, role)
);
CREATE INDEX IF NOT EXISTS idx_lcredit_person ON library_credit(person_id, role);
`

export const LIBRARY_CHAIN: MigrationChain = {
  target: 3,
  steps: {
    1: SCHEMA_LIBRARY_V1,
    2: `
ALTER TABLE library_file ADD COLUMN probe_error TEXT;
ALTER TABLE library_file ADD COLUMN lang TEXT;
`,
    3: SCHEMA_LIBRARY_V3,
  },
}
