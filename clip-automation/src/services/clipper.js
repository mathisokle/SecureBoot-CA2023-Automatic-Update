import { completeJSON } from './llm.js';
import { transcriptToPromptText } from './transcriber.js';

const CLIP_SCHEMA = {
  type: 'object',
  properties: {
    clips: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short internal title for this clip' },
          hook: { type: 'string', description: 'The opening line/moment that grabs attention' },
          start_seconds: { type: 'number', description: 'Clip start in the source video, seconds' },
          end_seconds: { type: 'number', description: 'Clip end in the source video, seconds' },
          virality_score: { type: 'integer', description: '1-100 estimate of short-form performance' },
          rationale: { type: 'string', description: 'One sentence: why this segment works as a clip' },
          youtube: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'YouTube Shorts title, <=100 chars' },
              description: { type: 'string', description: 'Description incl. hashtags' }
            },
            required: ['title', 'description'],
            additionalProperties: false
          },
          instagram: {
            type: 'object',
            properties: {
              caption: { type: 'string', description: 'Reels caption incl. hashtags, <=2200 chars' }
            },
            required: ['caption'],
            additionalProperties: false
          },
          tiktok: {
            type: 'object',
            properties: {
              caption: { type: 'string', description: 'TikTok caption incl. hashtags, <=2200 chars' }
            },
            required: ['caption'],
            additionalProperties: false
          }
        },
        required: [
          'title', 'hook', 'start_seconds', 'end_seconds',
          'virality_score', 'rationale', 'youtube', 'instagram', 'tiktok'
        ],
        additionalProperties: false
      }
    }
  },
  required: ['clips'],
  additionalProperties: false
};

const SYSTEM_PROMPT = `You are an expert short-form video editor and social media strategist.
You are given a timestamped transcript of a long-form video. Select the segments that will
perform best as vertical short-form clips (YouTube Shorts, Instagram Reels, TikTok).

Selection rules:
- Every clip must open on a strong hook: a bold claim, a question, a surprising fact, an
  emotional peak, or the setup of a payoff that lands inside the clip.
- A clip must be self-contained: a viewer with no context must understand it.
- Start and end on natural sentence boundaries taken from the transcript timestamps —
  never cut mid-sentence. Prefer starting a beat before the hook line.
- Respect the requested duration range strictly.
- Clips must not overlap each other.
- Write platform captions in the language of the transcript. Captions should be
  punchy, include 3-6 relevant hashtags, and never mention that this is a clip
  or reference "the full video" unless a source credit is requested.`;

export async function selectClips({ transcript, videoTitle, campaign }) {
  const promptText = transcriptToPromptText(transcript);

  const result = await completeJSON({
    system: SYSTEM_PROMPT,
    schema: CLIP_SCHEMA,
    user:
      `Video title: ${videoTitle || 'unknown'}\n` +
      `Requested number of clips: ${campaign.clips_per_video}\n` +
      `Clip duration: ${campaign.min_clip_seconds}-${campaign.max_clip_seconds} seconds\n` +
      (campaign.style_prompt ? `Extra guidance from the campaign owner: ${campaign.style_prompt}\n` : '') +
      `\nTimestamped transcript (format "[start-end] text", seconds):\n\n${promptText}\n\n` +
      `Return the best ${campaign.clips_per_video} clips (fewer if the material genuinely ` +
      `does not support that many strong clips).`,
  });

  const clips = Array.isArray(result.clips) ? result.clips : [];
  if (!clips.length) throw new Error('AI returned no clip data');

  // Sanity-clamp durations and ordering; drop degenerate segments.
  return clips
    .filter((c) => c.end_seconds > c.start_seconds + 5)
    .map((c) => ({
      ...c,
      start_seconds: Math.max(0, c.start_seconds),
      end_seconds: Math.min(
        c.end_seconds,
        c.start_seconds + campaign.max_clip_seconds + 5
      ),
    }));
}
