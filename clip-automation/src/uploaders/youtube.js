import fs from 'node:fs';
import { getSetting, setSetting } from '../db.js';

// YouTube Data API v3 resumable upload using an OAuth2 refresh token.
// Settings keys: yt_client_id, yt_client_secret, yt_refresh_token.

async function getAccessToken() {
  const clientId = getSetting('yt_client_id');
  const clientSecret = getSetting('yt_client_secret');
  const refreshToken = getSetting('yt_refresh_token');
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('YouTube credentials not configured (Settings → YouTube)');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`YouTube token refresh failed: ${data.error_description || data.error}`);
  return data.access_token;
}

export async function uploadToYouTube({ filePath, metadata }) {
  const accessToken = await getAccessToken();
  const yt = metadata.youtube || {};
  const body = {
    snippet: {
      title: (yt.title || 'Clip').slice(0, 100),
      description: yt.description || '',
      categoryId: '22',
    },
    status: { privacyStatus: getSetting('yt_privacy') || 'public', selfDeclaredMadeForKids: false },
  };

  const size = fs.statSync(filePath).size;
  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        'x-upload-content-length': String(size),
        'x-upload-content-type': 'video/mp4',
      },
      body: JSON.stringify(body),
    }
  );
  if (!initRes.ok) throw new Error(`YouTube upload init failed: ${await initRes.text()}`);
  const uploadUrl = initRes.headers.get('location');

  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(size) },
    body: fs.createReadStream(filePath),
    duplex: 'half',
  });
  const uploaded = await uploadRes.json();
  if (!uploadRes.ok) throw new Error(`YouTube upload failed: ${JSON.stringify(uploaded)}`);

  return {
    remoteId: uploaded.id,
    remoteUrl: `https://www.youtube.com/shorts/${uploaded.id}`,
  };
}

// Exchange an OAuth authorization code for a refresh token (used by Settings UI).
export async function exchangeYouTubeCode({ code, redirectUri }) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: getSetting('yt_client_id'),
      client_secret: getSetting('yt_client_secret'),
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.error || 'OAuth exchange failed');
  if (data.refresh_token) setSetting('yt_refresh_token', data.refresh_token);
  return Boolean(data.refresh_token);
}
