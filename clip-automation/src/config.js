import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.CLIPFLOW_DATA_DIR || path.join(ROOT_DIR, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const CLIPS_DIR = path.join(DATA_DIR, 'clips');
export const DB_PATH = path.join(DATA_DIR, 'clipflow.db');

export const PORT = Number(process.env.PORT || 3000);

// Public HTTPS base URL of this server. Required for Instagram Reels publishing,
// because the Instagram Graph API downloads the video from a URL you host.
export const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`;

// AI provider selection — see src/services/llm.js.
// 'anthropic' (default) or 'openai' (any OpenAI-compatible API: OpenAI,
// OpenRouter, Groq, DeepSeek, local Ollama, ...).
export const LLM_PROVIDER = (process.env.LLM_PROVIDER || 'anthropic').toLowerCase();
export const LLM_MODEL =
  process.env.LLM_MODEL ||
  process.env.ANTHROPIC_MODEL ||
  (LLM_PROVIDER === 'anthropic' ? 'claude-opus-5' : '');
export const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

// External binaries used by the pipeline.
export const YTDLP_BIN = process.env.YTDLP_BIN || 'yt-dlp';
export const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';

// How often the scheduler looks for campaign work (minutes).
export const SCHEDULER_INTERVAL_MINUTES = Number(process.env.SCHEDULER_INTERVAL_MINUTES || 10);
