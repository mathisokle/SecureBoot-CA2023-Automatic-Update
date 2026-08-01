import { getSetting } from '../db.js';
import { PUBLIC_BASE_URL } from '../config.js';

// Instagram Reels publishing via the Instagram Graph API.
// Requires a Business/Creator account linked to a Facebook Page.
// Settings keys: ig_user_id, ig_access_token (long-lived).
//
// Note: the Graph API downloads the video from a public URL, so this server
// must be reachable over HTTPS at PUBLIC_BASE_URL for Instagram publishing.

const GRAPH = 'https://graph.facebook.com/v21.0';

async function graph(pathname, params, method = 'POST') {
  const token = getSetting('ig_access_token');
  const url = new URL(`${GRAPH}${pathname}`);
  for (const [k, v] of Object.entries({ ...params, access_token: token })) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url, { method });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(`Instagram API error: ${data.error?.message || res.status}`);
  }
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function uploadToInstagram({ clipId, metadata }) {
  const igUserId = getSetting('ig_user_id');
  if (!igUserId || !getSetting('ig_access_token')) {
    throw new Error('Instagram credentials not configured (Settings → Instagram)');
  }

  const videoUrl = `${PUBLIC_BASE_URL}/media/clips/${clipId}/clip.mp4`;
  const caption = metadata.instagram?.caption || '';

  // 1. Create a media container; Instagram fetches the video from our URL.
  const container = await graph(`/${igUserId}/media`, {
    media_type: 'REELS',
    video_url: videoUrl,
    caption,
  });

  // 2. Wait for Instagram to finish processing the container.
  for (let i = 0; i < 60; i++) {
    const status = await graph(`/${container.id}`, { fields: 'status_code' }, 'GET');
    if (status.status_code === 'FINISHED') break;
    if (status.status_code === 'ERROR') throw new Error('Instagram failed to process the video');
    await sleep(5000);
  }

  // 3. Publish.
  const published = await graph(`/${igUserId}/media_publish`, { creation_id: container.id });
  return {
    remoteId: published.id,
    remoteUrl: `https://www.instagram.com/reel/${published.id}`,
  };
}
