const TIMESTAMP_RE = /(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})/;
const INLINE_TS_RE = /<((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})>/g;
const CUE_SPLIT_RE = /\r?\n\r?\n/;
const ARROW_RE = /-->/;

export function parseTimestamp(value) {
  const match = value.match(TIMESTAMP_RE);
  if (!match) throw new Error(`Timestamp tidak valid: ${value}`);
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const ms = Number(match[4]);
  return Number((hours * 3600 + minutes * 60 + seconds + ms / 1000).toFixed(3));
}

function cleanText(raw) {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ekstrak word timestamps asli dari tag inline VTT `<HH:MM:SS.mmm>`.
 * Mengembalikan null jika tidak ada tag timestamp kata (tidak mengarang timestamp).
 */
export function parseWordTimestamps(rawText, cueStart, cueEnd) {
  const matches = [...String(rawText ?? '').matchAll(INLINE_TS_RE)];
  if (matches.length < 2) return null;

  const words = [];
  let cursor = 0;
  let currentStart = cueStart;

  for (let i = 0; i <= matches.length; i++) {
    const match = matches[i];
    const chunkEndIdx = match ? match.index : rawText.length;
    const chunkEnd = match ? parseTimestamp(match[1]) : cueEnd;
    const chunkText = cleanText(rawText.slice(cursor, chunkEndIdx));

    if (chunkText) {
      const tokens = chunkText.split(' ').filter(Boolean);
      const wStart = Number(currentStart.toFixed(3));
      const wEnd = Number(Math.max(wStart, chunkEnd).toFixed(3));
      for (const word of tokens) {
        words.push({ word, start: wStart, end: wEnd });
      }
    }

    if (match) {
      cursor = match.index + match[0].length;
      currentStart = chunkEnd;
    }
  }

  return words.length > 0 ? words : null;
}

function parseRawCues(transcriptText) {
  const blocks = transcriptText.split(CUE_SPLIT_RE);
  const cues = [];

  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const arrowLine = lines.find((line) => ARROW_RE.test(line));
    if (!arrowLine) continue;

    const [startRaw, endRaw] = arrowLine.split(/\s*-->\s*/);
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw.split(/\s+/)[0]);
    const textLines = lines.slice(lines.indexOf(arrowLine) + 1);
    const rawJoined = textLines.join(' ');
    const text = cleanText(rawJoined);
    if (!text || end <= start) continue;

    const words = parseWordTimestamps(rawJoined, start, end);

    // Filter rolling caption YouTube yang mengirimkan ulang kalimat sama
    const prev = cues[cues.length - 1];
    if (prev && prev.text === text) {
      prev.end = Math.max(prev.end, end);
      if (words && (!prev.words || words.length > prev.words.length)) prev.words = words;
      continue;
    }
    if (prev && text.startsWith(prev.text) && text.length > prev.text.length) {
      prev.text = text;
      prev.end = Math.max(prev.end, end);
      if (words) prev.words = words;
      continue;
    }

    cues.push(words ? { start, end, text, words } : { start, end, text });
  }

  return cues;
}

/**
 * Normalisasi cue VTT/SRT menjadi segmen kalimat 6-10 detik ber-ID [S{id}|{detik}].
 */
export function parseTranscript(transcriptText) {
  const rawCues = parseRawCues(transcriptText);
  if (rawCues.length === 0) {
    return { segments: [], segmentMap: {}, formattedText: '' };
  }

  const segments = [];
  let currentWords = [];
  let currentWordItems = [];
  let segStart = rawCues[0].start;
  let segEnd = rawCues[0].end;

  for (let i = 0; i < rawCues.length; i++) {
    const cue = rawCues[i];
    if (currentWords.length === 0) segStart = cue.start;
    segEnd = cue.end;
    currentWords.push(cue.text);
    if (Array.isArray(cue.words)) currentWordItems.push(...cue.words);

    const duration = segEnd - segStart;
    const endsWithPunct = /[.!?]$/.test(cue.text);
    const nextCue = rawCues[i + 1];
    const willExceed = nextCue && (nextCue.end - segStart > 10.0);

    if ((duration >= 6.0 && endsWithPunct) || duration >= 10.0 || willExceed || !nextCue) {
      const id = `S${segments.length + 1}`;
      const text = currentWords.join(' ').replace(/\s+/g, ' ').trim();
      const seg = currentWordItems.length > 0
        ? { id, start: segStart, end: segEnd, text, words: currentWordItems }
        : { id, start: segStart, end: segEnd, text };
      segments.push(seg);
      currentWords = [];
      currentWordItems = [];
    }
  }

  const segmentMap = {};
  const formattedLines = [];

  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx];
    segmentMap[seg.id] = seg.words
      ? { start: seg.start, end: seg.end, text: seg.text, words: seg.words }
      : { start: seg.start, end: seg.end, text: seg.text };

    if (idx > 0) {
      const prevSeg = segments[idx - 1];
      const pauseSec = Number((seg.start - prevSeg.end).toFixed(2));
      if (pauseSec >= 0.45) {
        formattedLines.push(`[PAUSE ${pauseSec}s]`);
      }
    }

    formattedLines.push(`[${seg.id}|${Math.floor(seg.start)}] ${seg.text}`);
  }

  return {
    segments,
    segmentMap,
    formattedText: formattedLines.join('\n'),
  };
}
