import { db } from '../db.js';

// Channel monitoring uses YouTube's public RSS feeds, so no API key is needed
// for discovery. A feed lists the channel's ~15 most recent uploads.

const VIDEO_ID_RE = /(?:v=|\/shorts\/|youtu\.be\/|\/embed\/)([A-Za-z0-9_-]{11})/;

export function extractVideoId(url) {
  const m = String(url).match(VIDEO_ID_RE);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{11}$/.test(url)) return url;
  return null;
}

export async function resolveChannelId(sourceUrl) {
  // Accept a raw channel ID, a /channel/UC... URL, or a handle/@name URL.
  const direct = String(sourceUrl).match(/(UC[A-Za-z0-9_-]{22})/);
  if (direct) return direct[1];

  // For @handles and custom URLs, fetch the page and read the canonical channel ID.
  let url = sourceUrl;
  if (!/^https?:/.test(url)) url = `https://www.youtube.com/${url.startsWith('@') ? url : '@' + url}`;
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 ClipFlow' } });
  if (!res.ok) throw new Error(`Could not fetch channel page (${res.status})`);
  const html = await res.text();
  const m = html.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/) || html.match(/(UC[A-Za-z0-9_-]{22})/);
  if (!m) throw new Error('Could not resolve channel ID from URL');
  return m[1];
}

export async function fetchChannelUploads(channelId) {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  if (!res.ok) throw new Error(`RSS feed error ${res.status}`);
  const xml = await res.text();
  const entries = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRe.exec(xml)) !== null) {
    const block = m[1];
    const id = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = block.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
    const published = block.match(/<published>([^<]+)<\/published>/)?.[1] ?? null;
    if (id) entries.push({ id, title: decodeXml(title), published });
  }
  return entries;
}

function decodeXml(s) {
  return s
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}

// Returns newly-inserted video rows for a campaign (new uploads not yet tracked).
export async function discoverNewVideos(campaign) {
  const inserted = [];
  const insert = db.prepare(
    `INSERT OR IGNORE INTO videos (campaign_id, youtube_id, title, published_at)
     VALUES (?, ?, ?, ?)`
  );

  if (campaign.source_type === 'video') {
    const id = extractVideoId(campaign.source_url);
    if (!id) throw new Error(`Not a valid YouTube video URL: ${campaign.source_url}`);
    const r = insert.run(campaign.id, id, null, null);
    if (r.changes > 0) inserted.push(id);
  } else {
    let channelId = campaign.channel_id;
    if (!channelId) {
      channelId = await resolveChannelId(campaign.source_url);
      db.prepare('UPDATE campaigns SET channel_id = ? WHERE id = ?').run(channelId, campaign.id);
    }
    const uploads = await fetchChannelUploads(channelId);
    const isFirstCheck = !campaign.last_checked_at;
    for (const u of uploads) {
      // On the very first check only take the most recent upload, so a new
      // campaign doesn't immediately process the channel's entire back catalog.
      if (isFirstCheck && u !== uploads[0]) break;
      const r = insert.run(campaign.id, u.id, u.title, u.published);
      if (r.changes > 0) inserted.push(u.id);
    }
  }

  db.prepare("UPDATE campaigns SET last_checked_at = datetime('now') WHERE id = ?").run(campaign.id);
  // Return everything still in 'discovered' state so stuck items get retried too.
  return db
    .prepare(`SELECT * FROM videos WHERE campaign_id = ? AND status = 'discovered'`)
    .all(campaign.id);
}
