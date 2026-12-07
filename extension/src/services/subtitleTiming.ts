import { SubtitleCue } from '../types';

const NON_SPEECH_ONLY_RE =
  /^(?:\s*(?:\[[^\]]*\]|\([^)]*\)|（[^）]*）|【[^】]*】|[♪♫♩♬~〜ー・。、！？!?.\s]))+$/u;

export function isNonSpeechTagCue(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return true;
  return NON_SPEECH_ONLY_RE.test(trimmed);
}

export function normalizeSubtitleCueTimings(rawCues: SubtitleCue[]): SubtitleCue[] {
  if (!Array.isArray(rawCues) || rawCues.length === 0) return [];

  const valid = rawCues
    .filter((c) => c && typeof c.ja === 'string' && c.ja.trim().length > 0)
    .map((c, idx) => {
      const start = Math.max(0, Number(c.start) || 0);
      const rawEnd = Number(c.end);
      const end = Number.isFinite(rawEnd) && rawEnd > start ? rawEnd : start + 2.5;
      return {
        ...c,
        id: c.id || `${Math.round(start * 1000)}-${idx}`,
        start,
        end,
        ja: c.ja.trim(),
        vi: c.vi ? c.vi.trim() : undefined,
      };
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < valid.length; i++) {
    const cur = valid[i];
    const next = valid[i + 1];
    if (next && cur.end > next.start) {
      cur.end = Math.max(cur.start + 0.05, next.start - 0.01);
    }
    if (cur.end <= cur.start) {
      cur.end = cur.start + 0.5;
    }
  }
  return valid;
}

export function findActiveSubtitleCue(cues: SubtitleCue[], currentTime: number): SubtitleCue | null {
  if (!cues.length) return null;
  let lo = 0;
  let hi = cues.length - 1;
  let candidateIdx = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= currentTime + 0.02) {
      candidateIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidateIdx === -1) return null;
  const cue = cues[candidateIdx];
  return currentTime <= cue.end + 0.05 ? cue : null;
}

function parseTimestampToSeconds(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function parseSrtOrVtt(rawContent: string): SubtitleCue[] {
  const cleaned = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = cleaned.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const timeMatch = lines[timeLineIdx].match(
      /(\d{1,2}:?\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3})\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3})/
    );
    if (!timeMatch) continue;

    const start = parseTimestampToSeconds(timeMatch[1]);
    const end = parseTimestampToSeconds(timeMatch[2]);
    const textLines = lines
      .slice(timeLineIdx + 1)
      .map((l) => l.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean);
    if (!textLines.length) continue;

    const ja = textLines[0];
    const vi = textLines.length > 1 ? textLines.slice(1).join(' ') : undefined;
    cues.push({
      id: `upload-${Math.round(start * 1000)}-${cues.length}`,
      start,
      end: Math.max(start + 0.2, end),
      ja,
      vi,
    });
  }

  return normalizeSubtitleCueTimings(cues);
}
