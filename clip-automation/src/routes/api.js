import { Router } from 'express';
import { db, getSetting, setSetting } from '../db.js';
import { runCycle } from '../services/scheduler.js';
import { approveClip, processVideo } from '../services/pipeline.js';
import { exchangeYouTubeCode } from '../uploaders/youtube.js';
import { describeProvider, providerConfigured } from '../services/llm.js';

export const api = Router();

const asyncRoute = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) =>
    res.status(500).json({ error: String(err.message || err) })
  );

// ---------- Campaigns ----------

api.get('/campaigns', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM videos v WHERE v.campaign_id = c.id) AS video_count,
        (SELECT COUNT(*) FROM clips k WHERE k.campaign_id = c.id) AS clip_count,
        (SELECT COUNT(*) FROM clips k WHERE k.campaign_id = c.id AND k.status = 'published') AS published_count
       FROM campaigns c ORDER BY c.id DESC`
    )
    .all();
  res.json(rows);
});

api.post('/campaigns', (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.source_url) {
    return res.status(400).json({ error: 'name and source_url are required' });
  }
  const platforms = Array.isArray(b.platforms) ? b.platforms : [];
  const info = db
    .prepare(
      `INSERT INTO campaigns (name, source_type, source_url, platforms, clips_per_video,
        min_clip_seconds, max_clip_seconds, style_prompt, subtitle_style, auto_publish)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      b.name,
      b.source_type === 'video' ? 'video' : 'channel',
      b.source_url,
      JSON.stringify(platforms),
      Number(b.clips_per_video) || 3,
      Number(b.min_clip_seconds) || 20,
      Number(b.max_clip_seconds) || 60,
      b.style_prompt || '',
      JSON.stringify(b.subtitle_style || {}),
      b.auto_publish ? 1 : 0
    );
  res.json(db.prepare('SELECT * FROM campaigns WHERE id = ?').get(info.lastInsertRowid));
});

api.patch('/campaigns/:id', (req, res) => {
  const allowed = ['name', 'status', 'style_prompt', 'auto_publish', 'clips_per_video',
    'min_clip_seconds', 'max_clip_seconds'];
  const sets = [];
  const vals = [];
  for (const key of allowed) {
    if (key in (req.body || {})) {
      sets.push(`${key} = ?`);
      vals.push(req.body[key]);
    }
  }
  if ('platforms' in (req.body || {})) {
    sets.push('platforms = ?');
    vals.push(JSON.stringify(req.body.platforms));
  }
  if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
  db.prepare(`UPDATE campaigns SET ${sets.join(', ')} WHERE id = ?`).run(...vals, req.params.id);
  res.json(db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id));
});

api.delete('/campaigns/:id', (req, res) => {
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Kick off a scan/pipeline cycle immediately (also runs on the cron schedule).
api.post('/run-cycle', asyncRoute(async (req, res) => {
  runCycle().catch((err) => console.error('[run-cycle]', err));
  res.json({ ok: true, message: 'Cycle started in the background' });
}));

// Retry a failed video.
api.post('/videos/:id/retry', asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE videos SET status = 'discovered', error = NULL WHERE id = ?`).run(id);
  processVideo(id).catch((err) => console.error('[retry]', err.message));
  res.json({ ok: true });
}));

// ---------- Videos & Clips ----------

api.get('/videos', (req, res) => {
  res.json(
    db.prepare(
      `SELECT v.*, c.name AS campaign_name FROM videos v
       JOIN campaigns c ON c.id = v.campaign_id ORDER BY v.id DESC LIMIT 200`
    ).all()
  );
});

api.get('/clips', (req, res) => {
  const status = req.query.status;
  const base = `SELECT k.*, v.title AS video_title, v.youtube_id, c.name AS campaign_name
    FROM clips k JOIN videos v ON v.id = k.video_id JOIN campaigns c ON c.id = k.campaign_id`;
  const rows = status
    ? db.prepare(`${base} WHERE k.status = ? ORDER BY k.id DESC LIMIT 200`).all(status)
    : db.prepare(`${base} ORDER BY k.id DESC LIMIT 200`).all();
  res.json(rows);
});

api.post('/clips/:id/approve', asyncRoute(async (req, res) => {
  approveClip(Number(req.params.id));
  res.json({ ok: true });
}));

api.post('/clips/:id/reject', (req, res) => {
  db.prepare(`UPDATE clips SET status = 'rejected' WHERE id = ?`).run(req.params.id);
  res.json({ ok: true });
});

api.get('/uploads', (req, res) => {
  res.json(
    db.prepare(
      `SELECT u.*, k.title AS clip_title FROM uploads u
       JOIN clips k ON k.id = u.clip_id ORDER BY u.id DESC LIMIT 200`
    ).all()
  );
});

api.post('/uploads/:id/retry', (req, res) => {
  db.prepare(`UPDATE uploads SET status = 'queued', error = NULL WHERE id = ?`).run(req.params.id);
  res.json({ ok: true });
});

// ---------- Settings ----------

const SETTING_KEYS = [
  'yt_client_id', 'yt_client_secret', 'yt_refresh_token', 'yt_privacy',
  'ig_user_id', 'ig_access_token',
  'tiktok_access_token', 'tiktok_privacy',
];
const SECRET_KEYS = new Set(['yt_client_secret', 'yt_refresh_token', 'ig_access_token', 'tiktok_access_token']);

api.get('/settings', (req, res) => {
  const out = {};
  for (const key of SETTING_KEYS) {
    const val = getSetting(key);
    out[key] = val ? (SECRET_KEYS.has(key) ? '••••••••' : val) : '';
    out[`${key}_set`] = Boolean(val);
  }
  out.ai_configured = providerConfigured();
  out.ai_provider = describeProvider();
  res.json(out);
});

api.post('/settings', (req, res) => {
  for (const [key, value] of Object.entries(req.body || {})) {
    if (!SETTING_KEYS.includes(key)) continue;
    if (value === '' || value === '••••••••') continue; // ignore untouched masked values
    setSetting(key, String(value));
  }
  res.json({ ok: true });
});

api.post('/settings/youtube-oauth', asyncRoute(async (req, res) => {
  const gotRefreshToken = await exchangeYouTubeCode({
    code: req.body.code,
    redirectUri: req.body.redirect_uri,
  });
  res.json({ ok: true, refresh_token_saved: gotRefreshToken });
}));
