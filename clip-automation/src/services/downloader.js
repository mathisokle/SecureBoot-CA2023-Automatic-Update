import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_DIR, YTDLP_BIN } from '../config.js';

export function run(bin, args, { timeoutMs = 30 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${bin} timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`${bin} failed to start: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${bin} exited ${code}: ${err.slice(-2000)}`));
    });
  });
}

// Downloads the video (<=1080p mp4) and English auto-subtitles. Returns
// { filePath, subtitlePath } — subtitlePath may be null if none exist.
export async function downloadVideo(youtubeId) {
  const dir = path.join(MEDIA_DIR, youtubeId);
  fs.mkdirSync(dir, { recursive: true });
  const outTemplate = path.join(dir, 'source.%(ext)s');

  await run(YTDLP_BIN, [
    '-f', 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best',
    '--merge-output-format', 'mp4',
    '--write-auto-subs', '--write-subs',
    '--sub-langs', 'en.*,en',
    '--sub-format', 'vtt',
    '--no-playlist',
    '-o', outTemplate,
    `https://www.youtube.com/watch?v=${youtubeId}`,
  ]);

  const files = fs.readdirSync(dir);
  const video = files.find((f) => f.startsWith('source.') && f.endsWith('.mp4'));
  if (!video) throw new Error('yt-dlp finished but no mp4 found');
  const vtt = files.find((f) => f.endsWith('.vtt'));
  return {
    filePath: path.join(dir, video),
    subtitlePath: vtt ? path.join(dir, vtt) : null,
  };
}
