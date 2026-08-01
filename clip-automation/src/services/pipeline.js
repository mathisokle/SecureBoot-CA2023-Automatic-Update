import fs from 'node:fs';
import { db } from '../db.js';
import { downloadVideo } from './downloader.js';
import { parseVtt } from './transcriber.js';
import { selectClips } from './clipper.js';
import { renderClip } from './renderer.js';
import { queueUploads } from '../uploaders/index.js';

const setVideoStatus = (id, status, error = null) =>
  db.prepare('UPDATE videos SET status = ?, error = ? WHERE id = ?').run(status, error, id);

// Runs one video through the full pipeline:
// download → transcript → AI clip selection → render → (auto-)queue uploads.
export async function processVideo(videoId) {
  const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(videoId);
  if (!video) throw new Error(`video ${videoId} not found`);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(video.campaign_id);

  try {
    setVideoStatus(video.id, 'downloading');
    const { filePath, subtitlePath } = await downloadVideo(video.youtube_id);
    db.prepare('UPDATE videos SET file_path = ? WHERE id = ?').run(filePath, video.id);

    setVideoStatus(video.id, 'transcribing');
    if (!subtitlePath) {
      throw new Error(
        'No subtitles available for this video. Enable captions on the source, or add a Whisper transcription step.'
      );
    }
    const transcript = parseVtt(fs.readFileSync(subtitlePath, 'utf8'));
    if (transcript.length === 0) throw new Error('Transcript is empty after parsing');
    db.prepare('UPDATE videos SET transcript = ? WHERE id = ?').run(
      JSON.stringify(transcript),
      video.id
    );

    setVideoStatus(video.id, 'clipping');
    const clips = await selectClips({ transcript, videoTitle: video.title, campaign });
    if (clips.length === 0) throw new Error('AI found no suitable clip segments');

    setVideoStatus(video.id, 'rendering');
    const insertClip = db.prepare(
      `INSERT INTO clips (video_id, campaign_id, title, hook, start_seconds, end_seconds,
        virality_score, rationale, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const subtitleStyle = JSON.parse(campaign.subtitle_style || '{}');
    const platforms = JSON.parse(campaign.platforms || '[]');

    for (const c of clips) {
      const { lastInsertRowid: clipId } = insertClip.run(
        video.id, campaign.id, c.title, c.hook, c.start_seconds, c.end_seconds,
        c.virality_score, c.rationale,
        JSON.stringify({ youtube: c.youtube, instagram: c.instagram, tiktok: c.tiktok })
      );
      try {
        const outPath = await renderClip({
          clipId,
          sourcePath: filePath,
          transcript,
          start: c.start_seconds,
          end: c.end_seconds,
          subtitleStyle,
        });
        const status = campaign.auto_publish ? 'approved' : 'rendered';
        db.prepare('UPDATE clips SET file_path = ?, status = ? WHERE id = ?').run(
          outPath, status, clipId
        );
        if (campaign.auto_publish) {
          queueUploads({ id: clipId }, platforms);
        }
      } catch (err) {
        db.prepare(`UPDATE clips SET status = 'error', error = ? WHERE id = ?`).run(
          String(err.message || err), clipId
        );
      }
    }

    setVideoStatus(video.id, 'done');
  } catch (err) {
    setVideoStatus(video.id, 'error', String(err.message || err));
    throw err;
  }
}

// Manually approve a rendered clip → queue its uploads.
export function approveClip(clipId) {
  const clip = db.prepare('SELECT * FROM clips WHERE id = ?').get(clipId);
  if (!clip) throw new Error('clip not found');
  if (!clip.file_path) throw new Error('clip has no rendered file');
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(clip.campaign_id);
  db.prepare(`UPDATE clips SET status = 'approved' WHERE id = ?`).run(clipId);
  queueUploads(clip, JSON.parse(campaign.platforms || '[]'));
}
