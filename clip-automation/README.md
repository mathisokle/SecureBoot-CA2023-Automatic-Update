# ✂️ ClipFlow — AI Clipping Campaign Automation

A self-hosted web app that automates the whole short-form clip workflow:

1. **Watch** — campaigns monitor YouTube channels for new uploads (or target existing videos).
2. **Clip** — new videos are downloaded, transcribed, and Claude picks the most viral-worthy segments.
3. **Render** — ffmpeg cuts each segment, converts it to 9:16 vertical (1080×1920), and burns in word-chunked subtitles.
4. **Caption** — Claude writes platform-specific titles, captions, and hashtags for every clip.
5. **Distribute** — clips are published to **YouTube Shorts**, **Instagram Reels**, and **TikTok**, either automatically or after one-click review in the dashboard.

Everything runs on a schedule — create a campaign, connect your accounts, and it keeps producing clips as new videos appear.

## Requirements

- Node.js ≥ 20
- [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) and [`ffmpeg`](https://ffmpeg.org/) on `PATH`
- An Anthropic API key (`ANTHROPIC_API_KEY`)

## Quick start

```bash
cd clip-automation
npm install
export ANTHROPIC_API_KEY=sk-ant-...
npm start
# open http://localhost:3000
```

Create a campaign, then press **▶ Run cycle now** (or wait for the scheduler — every 10 minutes by default).

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Required for AI clip selection + captions |
| `ANTHROPIC_MODEL` | `claude-opus-5` | Claude model used by the clipper |
| `PORT` | `3000` | Web server port |
| `PUBLIC_BASE_URL` | `http://localhost:PORT` | Public HTTPS URL of this server — **required for Instagram**, whose API downloads videos from a URL you host |
| `SCHEDULER_INTERVAL_MINUTES` | `10` | How often campaigns are scanned |
| `YTDLP_BIN` / `FFMPEG_BIN` | `yt-dlp` / `ffmpeg` | Binary paths |
| `CLIPFLOW_DATA_DIR` | `./data` | Where the DB, downloads, and rendered clips live |

## Connecting the platforms (Settings tab)

**YouTube Shorts** — create a Google Cloud project, enable the *YouTube Data API v3*, create an OAuth client (type: Web), and complete the consent flow once to obtain a **refresh token** (paste it in Settings, or use the `/api/settings/youtube-oauth` code-exchange endpoint). Scope needed: `https://www.googleapis.com/auth/youtube.upload`.

**Instagram Reels** — needs an Instagram **Business/Creator** account linked to a Facebook Page. Create a Meta app, obtain a long-lived access token with `instagram_content_publish`, and enter your IG user ID + token. Instagram downloads the clip from `PUBLIC_BASE_URL`, so the server must be publicly reachable over HTTPS.

**TikTok** — create a TikTok developer app and get it approved for the **Content Posting API**; paste the user access token. Unaudited apps can only post as `SELF_ONLY` (private) — the default here until your app passes TikTok's audit.

## How the pipeline works

```
scheduler (cron) ─▶ monitor (YouTube RSS, no API key needed)
                       │ new video
                       ▼
                  yt-dlp download + auto-captions (VTT)
                       ▼
                  transcript parser (dedup rolling captions)
                       ▼
                  Claude (structured output): clip segments + hooks
                  + per-platform titles/captions/hashtags in one call
                       ▼
                  ffmpeg: cut → 9:16 crop → burn ASS subtitles
                       ▼
        auto-publish? ──yes──▶ upload queue ─▶ YouTube / Instagram / TikTok
              │no
              ▼
        dashboard review queue (approve / reject)
```

## Notes & limitations

- Discovery uses YouTube's public RSS feeds (≈15 latest uploads per channel); on a campaign's **first** scan only the most recent upload is taken, so a new campaign doesn't chew through a channel's entire back catalog.
- Videos without captions currently fail with a clear error — wire in Whisper in `src/services/pipeline.js` if you need transcription for caption-less sources.
- Only clip content you own or have permission to redistribute. Platform APIs also enforce their own content policies and rate limits.
- Credentials are stored in the local SQLite database (`data/clipflow.db`) — keep the data directory private.
