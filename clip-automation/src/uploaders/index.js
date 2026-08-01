import { db } from '../db.js';
import { uploadToYouTube } from './youtube.js';
import { uploadToInstagram } from './instagram.js';
import { uploadToTikTok } from './tiktok.js';

const UPLOADERS = {
  youtube: uploadToYouTube,
  instagram: uploadToInstagram,
  tiktok: uploadToTikTok,
};

export function queueUploads(clip, platforms) {
  const insert = db.prepare('INSERT INTO uploads (clip_id, platform) VALUES (?, ?)');
  for (const platform of platforms) {
    if (UPLOADERS[platform]) insert.run(clip.id, platform);
  }
}

export async function processQueuedUploads() {
  const queued = db
    .prepare(
      `SELECT u.*, c.file_path, c.metadata FROM uploads u
       JOIN clips c ON c.id = u.clip_id
       WHERE u.status = 'queued' ORDER BY u.id LIMIT 5`
    )
    .all();

  for (const upload of queued) {
    db.prepare(`UPDATE uploads SET status = 'uploading' WHERE id = ?`).run(upload.id);
    try {
      const result = await UPLOADERS[upload.platform]({
        clipId: upload.clip_id,
        filePath: upload.file_path,
        metadata: JSON.parse(upload.metadata || '{}'),
      });
      db.prepare(
        `UPDATE uploads SET status = 'published', remote_id = ?, remote_url = ?,
         published_at = datetime('now'), error = NULL WHERE id = ?`
      ).run(result.remoteId ?? null, result.remoteUrl ?? null, upload.id);
    } catch (err) {
      db.prepare(`UPDATE uploads SET status = 'error', error = ? WHERE id = ?`).run(
        String(err.message || err),
        upload.id
      );
    }
    // Mark the clip published once every one of its uploads has succeeded.
    const remaining = db
      .prepare(`SELECT COUNT(*) AS n FROM uploads WHERE clip_id = ? AND status != 'published'`)
      .get(upload.clip_id);
    if (remaining.n === 0) {
      db.prepare(`UPDATE clips SET status = 'published' WHERE id = ?`).run(upload.clip_id);
    }
  }
  return queued.length;
}
