// Parses WebVTT subtitle files (YouTube auto-captions) into a clean transcript:
// [{ start, end, text }] with seconds and de-duplicated rolling-caption text.

function tsToSeconds(ts) {
  const m = ts.match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
  if (!m) return null;
  const [, h, min, s, ms] = m;
  return (Number(h || 0) * 3600) + Number(min) * 60 + Number(s) + Number(ms) / 1000;
}

export function parseVtt(vttContent) {
  const lines = vttContent.split(/\r?\n/);
  const cues = [];
  for (let i = 0; i < lines.length; i++) {
    const timing = lines[i].match(/([\d:.,]+)\s+-->\s+([\d:.,]+)/);
    if (!timing) continue;
    const start = tsToSeconds(timing[1]);
    const end = tsToSeconds(timing[2]);
    const textLines = [];
    for (let j = i + 1; j < lines.length && lines[j].trim() !== ''; j++) {
      textLines.push(lines[j]);
      i = j;
    }
    const text = textLines
      .join(' ')
      .replace(/<[^>]+>/g, '')     // strip inline word-timing tags
      .replace(/\s+/g, ' ')
      .trim();
    if (start != null && end != null && text) cues.push({ start, end, text });
  }

  // YouTube auto-captions repeat lines as a rolling window; drop duplicates.
  const out = [];
  for (const cue of cues) {
    const prev = out[out.length - 1];
    if (prev && (cue.text === prev.text || prev.text.endsWith(cue.text))) {
      prev.end = Math.max(prev.end, cue.end);
      continue;
    }
    if (prev && cue.text.startsWith(prev.text)) {
      prev.text = cue.text;
      prev.end = Math.max(prev.end, cue.end);
      continue;
    }
    out.push({ ...cue });
  }
  return out;
}

// Formats the transcript for the AI clipper prompt: "[12.4-15.9] some words".
export function transcriptToPromptText(segments, maxChars = 350_000) {
  let text = segments
    .map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`)
    .join('\n');
  if (text.length > maxChars) text = text.slice(0, maxChars) + '\n[transcript truncated]';
  return text;
}

// Returns the transcript slice overlapping [start, end], re-based to clip time.
export function sliceTranscript(segments, start, end) {
  return segments
    .filter((s) => s.end > start && s.start < end)
    .map((s) => ({
      start: Math.max(0, s.start - start),
      end: Math.min(end - start, s.end - start),
      text: s.text,
    }));
}
