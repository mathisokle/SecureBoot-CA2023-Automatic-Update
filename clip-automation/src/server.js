import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './routes/api.js';
import { startScheduler } from './services/scheduler.js';
import { PORT, CLIPS_DIR } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '2mb' }));

app.use('/api', api);
// Rendered clips are served here — the dashboard previews them, and Instagram's
// Graph API fetches them from /media/clips/:id/clip.mp4 during publishing.
app.use('/media/clips', express.static(CLIPS_DIR));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.listen(PORT, () => {
  console.log(`ClipFlow dashboard running at http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn('[warn] ANTHROPIC_API_KEY is not set — AI clip selection will fail until it is.');
  }
  startScheduler();
});
