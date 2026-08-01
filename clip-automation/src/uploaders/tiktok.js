import fs from 'node:fs';
import { getSetting } from '../db.js';

// TikTok Content Posting API (direct post, FILE_UPLOAD source).
// Requires a TikTok developer app approved for content posting.
// Settings keys: tiktok_access_token.

const API = 'https://open.tiktokapis.com/v2';

export async function uploadToTikTok({ filePath, metadata }) {
  const token = getSetting('tiktok_access_token');
  if (!token) throw new Error('TikTok credentials not configured (Settings → TikTok)');

  const size = fs.statSync(filePath).size;
  const caption = metadata.tiktok?.caption || '';

  // 1. Initialize a direct-post upload.
  const initRes = await fetch(`${API}/post/publish/video/init/`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      post_info: {
        title: caption.slice(0, 2200),
        privacy_level: getSetting('tiktok_privacy') || 'SELF_ONLY',
        disable_comment: false,
        disable_duet: false,
        disable_stitch: false,
      },
      source_info: {
        source: 'FILE_UPLOAD',
        video_size: size,
        chunk_size: size,
        total_chunk_count: 1,
      },
    }),
  });
  const init = await initRes.json();
  if (!initRes.ok || init.error?.code !== 'ok') {
    throw new Error(`TikTok init failed: ${init.error?.message || initRes.status}`);
  }

  // 2. Upload the file in a single chunk.
  const uploadRes = await fetch(init.data.upload_url, {
    method: 'PUT',
    headers: {
      'content-type': 'video/mp4',
      'content-length': String(size),
      'content-range': `bytes 0-${size - 1}/${size}`,
    },
    body: fs.createReadStream(filePath),
    duplex: 'half',
  });
  if (!uploadRes.ok) throw new Error(`TikTok upload failed: ${uploadRes.status}`);

  return {
    remoteId: init.data.publish_id,
    remoteUrl: null, // TikTok assigns the final URL after server-side processing
  };
}
