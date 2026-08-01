import cron from 'node-cron';
import { db } from '../db.js';
import { discoverNewVideos } from './monitor.js';
import { processVideo } from './pipeline.js';
import { processQueuedUploads } from '../uploaders/index.js';
import { SCHEDULER_INTERVAL_MINUTES } from '../config.js';

let running = false;

export async function runCycle() {
  if (running) return; // never overlap cycles
  running = true;
  try {
    const campaigns = db.prepare(`SELECT * FROM campaigns WHERE status = 'active'`).all();
    for (const campaign of campaigns) {
      try {
        const newVideos = await discoverNewVideos(campaign);
        for (const video of newVideos) {
          console.log(`[pipeline] campaign "${campaign.name}": processing ${video.youtube_id}`);
          await processVideo(video.id).catch((err) =>
            console.error(`[pipeline] video ${video.youtube_id} failed: ${err.message}`)
          );
        }
      } catch (err) {
        console.error(`[monitor] campaign "${campaign.name}" failed: ${err.message}`);
      }
    }
    const uploaded = await processQueuedUploads();
    if (uploaded) console.log(`[uploads] processed ${uploaded} queued upload(s)`);
  } finally {
    running = false;
  }
}

export function startScheduler() {
  const every = Math.max(1, SCHEDULER_INTERVAL_MINUTES);
  cron.schedule(`*/${every} * * * *`, () => {
    runCycle().catch((err) => console.error('[scheduler] cycle error:', err));
  });
  console.log(`[scheduler] checking campaigns every ${every} minute(s)`);
}
