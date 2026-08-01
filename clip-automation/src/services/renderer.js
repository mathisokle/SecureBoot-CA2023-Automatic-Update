import fs from 'node:fs';
import path from 'node:path';
import { CLIPS_DIR, FFMPEG_BIN } from '../config.js';
import { run } from './downloader.js';
import { sliceTranscript } from './transcriber.js';

const DEFAULT_STYLE = {
  font: 'Arial',
  fontsize: 16,
  primary_color: '&H00FFFFFF', // white (ASS BGR)
  outline_color: '&H00000000', // black
  outline: 2,
  bold: 1,
  margin_v: 60,
};

function assTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.round((seconds % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAss(text) {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')');
}

// Splits a transcript segment into short caption chunks (max ~5 words) so
// subtitles read like typical short-form captions rather than paragraphs.
function chunkSegment(seg, maxWords = 5) {
  const words = seg.text.split(' ');
  const chunks = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords).join(' '));
  }
  const dur = (seg.end - seg.start) / chunks.length;
  return chunks.map((text, i) => ({
    start: seg.start + i * dur,
    end: seg.start + (i + 1) * dur,
    text,
  }));
}

export function buildAss(transcriptSlice, styleOverrides = {}) {
  const st = { ...DEFAULT_STYLE, ...styleOverrides };
  const events = transcriptSlice
    .flatMap((seg) => chunkSegment(seg))
    .map(
      (c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Cap,,0,0,0,,${escapeAss(c.text)}`
    )
    .join('\n');

  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,${st.font},${st.fontsize * 4},${st.primary_color},&H000000FF,${st.outline_color},&H80000000,${st.bold},0,0,0,100,100,0,0,1,${st.outline * 2},1,2,60,60,${st.margin_v * 4},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}
`;
}

// Cuts [start, end] out of the source, converts to 1080x1920 vertical
// (center-crop), and burns the subtitles in.
export async function renderClip({ clipId, sourcePath, transcript, start, end, subtitleStyle }) {
  const outDir = path.join(CLIPS_DIR, String(clipId));
  fs.mkdirSync(outDir, { recursive: true });
  const assPath = path.join(outDir, 'captions.ass');
  const outPath = path.join(outDir, 'clip.mp4');

  const slice = sliceTranscript(transcript, start, end);
  fs.writeFileSync(assPath, buildAss(slice, subtitleStyle));

  // ffmpeg's subtitles filter needs the path escaped inside the filter graph.
  const assFilterPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const vf = [
    "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)'",
    'scale=1080:1920',
    `subtitles='${assFilterPath}'`,
  ].join(',');

  await run(FFMPEG_BIN, [
    '-y',
    '-ss', String(start),
    '-to', String(end),
    '-i', sourcePath,
    '-vf', vf,
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '21',
    '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart',
    outPath,
  ]);

  return outPath;
}
