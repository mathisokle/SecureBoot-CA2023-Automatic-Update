import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './routes/api.js';
import { startScheduler } from './services/scheduler.js';
import { PORT, CLIPS_DIR } from './config.js';
import { describeProvider, providerConfigured } from './services/llm.js';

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
  console.log(`[llm] provider: ${describeProvider()}`);
  if (!providerConfigured()) {
    console.warn('[warn] AI provider is not fully configured — clip selection will fail. See README (AI provider).');
  }
  startScheduler();
});
