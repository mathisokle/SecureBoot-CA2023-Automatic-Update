import fs from 'node:fs';
import Database from 'better-sqlite3';
import { DATA_DIR, MEDIA_DIR, CLIPS_DIR, DB_PATH } from './config.js';

for (const dir of [DATA_DIR, MEDIA_DIR, CLIPS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'channel',      -- 'channel' | 'video'
  source_url TEXT NOT NULL,
  channel_id TEXT,
  platforms TEXT NOT NULL DEFAULT '[]',             -- JSON: ["youtube","instagram","tiktok"]
  clips_per_video INTEGER NOT NULL DEFAULT 3,
  min_clip_seconds INTEGER NOT NULL DEFAULT 20,
  max_clip_seconds INTEGER NOT NULL DEFAULT 60,
  style_prompt TEXT DEFAULT '',                     -- extra guidance for the AI clipper
  subtitle_style TEXT NOT NULL DEFAULT '{}',        -- JSON: {fontsize, primary_color, ...}
  auto_publish INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',            -- 'active' | 'paused'
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  youtube_id TEXT NOT NULL,
  title TEXT,
  published_at TEXT,
  file_path TEXT,
  transcript TEXT,                                  -- JSON: [{start, end, text}]
  status TEXT NOT NULL DEFAULT 'discovered',        -- discovered|downloading|transcribing|clipping|rendering|done|error
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (campaign_id, youtube_id)
);

CREATE TABLE IF NOT EXISTS clips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  hook TEXT,
  start_seconds REAL NOT NULL,
  end_seconds REAL NOT NULL,
  virality_score INTEGER,
  rationale TEXT,
  file_path TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',              -- JSON: per-platform {title, caption, hashtags}
  status TEXT NOT NULL DEFAULT 'pending',           -- pending|rendered|approved|rejected|published|error
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clip_id INTEGER NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,                           -- youtube|instagram|tiktok
  status TEXT NOT NULL DEFAULT 'queued',            -- queued|uploading|published|error
  remote_id TEXT,
  remote_url TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}
