import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdir, mkdir, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function getMaxGamingCandidates(durationSec = 0) {
  const configured = Number.parseInt(process.env.GAMING_MAX_CANDIDATES, 10);
  if (Number.isInteger(configured) && configured > 0) return configured;
  if (durationSec > 5400) return 25;
  if (durationSec > 1800) return 18;
  return 12;
}

const REACTION_RE = /\b(anjir|gila|kaget|clutch|mati|pecah|wkwk+|haha+|omg|wtf|no way|bro|buset|sumpah)\b/gi;

export function mergePeaks(peaks, { durationSec = 0, maxCandidates = getMaxGamingCandidates(durationSec) } = {}) {
  const minGap = durationSec > 1800 ? 60 : 20;
  const sorted = [...peaks].sort((a, b) => a.peak_sec - b.peak_sec);
  const groups = [];
  for (const peak of sorted) {
    const last = groups.at(-1);
    if (last && peak.peak_sec - last.peak_sec < minGap) {
      if (peak.score > last.score) Object.assign(last, peak);
    } else groups.push({ ...peak });
  }
  return groups.sort((a, b) => b.score - a.score).slice(0, maxCandidates);
}

export function extractHeatmapPeaks(heatmap = [], { durationSec = 0, maxCandidates = getMaxGamingCandidates(durationSec) } = {}) {
  const values = heatmap.map((x) => typeof x === 'number' ? { time: 0, value: x } : x).filter((x) => Number.isFinite(Number(x.value)));
  return mergePeaks(
    values.filter((x, i) => Number(x.value) >= 0.65 && Number(x.value) >= Number(values[i - 1]?.value ?? -Infinity) && Number(x.value) >= Number(values[i + 1]?.value ?? -Infinity))
      .map((x) => ({ peak_sec: Number(x.time ?? x.start_time ?? x.timestamp ?? 0), score: Number(x.value), source: 'heatmap' })),
    { durationSec, maxCandidates },
  );
}

export function extractTranscriptPeaks(cues = [], durationSec = 0, maxCandidates = getMaxGamingCandidates(durationSec)) {
  const windows = new Map();
  for (const cue of cues) {
    const start = Number(cue.start ?? cue.start_sec ?? 0);
    const text = String(cue.text || '');
    const win = Math.floor(start / 15) * 15;
    const entry = windows.get(win) || { reactionScore: 0, count: 0 };
    const bangs = (text.match(/!/g) || []).length;
    const words = (text.match(REACTION_RE) || []).length * 2;
    const caps = (text.match(/[A-Z]{3,}/g) || []).length * 1.5;
    entry.reactionScore += bangs + words + caps;
    entry.count += 1;
    windows.set(win, entry);
  }
  const peaks = [];
  for (const [win, { reactionScore, count }] of windows) {
    const score = reactionScore + (count >= 4 ? count * 0.5 : 0);
    if (score > 0) peaks.push({ peak_sec: win + 7.5, score, source: 'transcript_burst' });
  }
  return mergePeaks(peaks, { durationSec, maxCandidates });
}

export function buildAudioSampleRanges(durationSec) {
  if (!(durationSec > 2700)) return [];
  return [0.10, 0.26, 0.42, 0.58, 0.74, 0.90].map((ratio) => {
    const startSec = Math.max(0, Math.round(durationSec * ratio));
    const endSec = Math.min(durationSec, startSec + 600);
    return { startSec, endSec };
  });
}

export function parseAstatsPeaks(stderr = [], { durationSec = 0, maxCandidates = getMaxGamingCandidates(durationSec) } = {}) {
  const lines = Array.isArray(stderr) ? stderr : String(stderr).split(/\r?\n/);
  const points = [];
  let time = 0;
  for (const line of lines) {
    const tm = line.match(/time[:= ]+([\d.]+)/i); if (tm) time = Number(tm[1]);
    const m = line.match(/(?:RMS|mean_volume|lavfi.astats.*RMS)\s*(?:level|.*?)[=: ]\s*(-?[\d.]+)/i);
    if (m && Number.isFinite(Number(m[1]))) points.push({ time, db: Number(m[1]) });
  }
  if (!points.length) return [];
  const mean = points.reduce((s, p) => s + p.db, 0) / points.length;
  const sd = Math.sqrt(points.reduce((s, p) => s + (p.db - mean) ** 2, 0) / points.length) || 1;
  return mergePeaks(
    points.filter((p, i) => p.db - mean >= Math.max(3, sd) && p.db >= (points[i - 1]?.db ?? -Infinity) && p.db >= (points[i + 1]?.db ?? -Infinity))
      .map((p) => ({ peak_sec: p.time, score: Math.min(1, (p.db - mean) / (3 * sd)), source: 'audio_peak' })),
    { durationSec, maxCandidates },
  );
}

export async function extractAudioPeaks(videoPathOrUrl, { projectId = 'unknown', durationSec = 0, run = execFileAsync, tmpDir = resolve(root, 'storage/tmp'), maxCandidates = getMaxGamingCandidates(durationSec) } = {}) {
  await mkdir(tmpDir, { recursive: true });
  const ytdlp = process.env.YTDLP_PATH || 'yt-dlp';
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  const isUrl = /^https?:\/\//i.test(videoPathOrUrl);
  try {
    if (durationSec > 2700 && isUrl) {
      const allPeaks = [];
      for (const [idx, block] of buildAudioSampleRanges(durationSec).entries()) {
        const out = resolve(tmpDir, `project_${projectId}_audio_${idx}.%(ext)s`);
        await run(ytdlp, ['--concurrent-fragments', '8', '--download-sections', `*${block.startSec}-${block.endSec}`, '-f', 'worstaudio', '--no-playlist', '-o', out, videoPathOrUrl], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
        const file = out.replace('%(ext)s', 'm4a');
        const res = await run(ffmpeg, ['-i', file, '-vn', '-ac', '1', '-ar', '8000', '-af', 'astats=metadata=1:reset=1', '-f', 'null', '-'], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
        for (const p of parseAstatsPeaks(res.stderr, { durationSec, maxCandidates })) allPeaks.push({ ...p, peak_sec: block.startSec + p.peak_sec });
      }
      return mergePeaks(allPeaks, { durationSec, maxCandidates });
    }
    let file = videoPathOrUrl;
    if (isUrl) {
      const output = resolve(tmpDir, `project_${projectId}_audio.%(ext)s`);
      await run(ytdlp, ['--concurrent-fragments', '8', '-f', 'worstaudio', '--no-playlist', '-o', output, videoPathOrUrl], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
      file = output.replace('%(ext)s', 'm4a');
    }
    const result = await run(ffmpeg, ['-i', file, '-vn', '-ac', '1', '-ar', '8000', '-af', 'astats=metadata=1:reset=1', '-f', 'null', '-'], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
    return parseAstatsPeaks(result.stderr, { durationSec, maxCandidates });
  } finally {
    for (const name of await readdir(tmpDir).catch(() => [])) if (name.startsWith(`project_${projectId}_audio`)) await unlink(resolve(tmpDir, name)).catch(() => {});
  }
}

function formatWindowTranscript(segs = []) {
  const parts = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const start = Number(s.start ?? s.start_sec ?? 0);
    if (i > 0) {
      const prevEnd = Number(segs[i - 1].end ?? segs[i - 1].end_sec ?? 0);
      const gap = start - prevEnd;
      if (gap >= 0.45) parts.push(`[PAUSE ${gap.toFixed(1)}s]`);
    }
    const id = s.id || `S${i + 1}`;
    parts.push(`[${id}|${Math.round(start)}] ${s.text}`);
  }
  return parts.join(' ');
}

export function buildGamingCandidateWindows(peaks = [], segments = [], { durationSec = 0 } = {}) {
  const raw = peaks.map((peak) => {
    const start_sec = Math.max(0, peak.peak_sec - 90);
    const rawEnd = peak.peak_sec + 90;
    const end_sec = durationSec > 0 ? Math.min(durationSec, rawEnd) : rawEnd;
    return { ...peak, start_sec, end_sec };
  }).sort((a, b) => a.start_sec - b.start_sec);

  const merged = [];
  for (const win of raw) {
    const last = merged.at(-1);
    if (last && win.start_sec <= last.end_sec) {
      last.end_sec = Math.max(last.end_sec, win.end_sec);
      if (win.score > last.score) {
        last.peak_sec = win.peak_sec;
        last.score = win.score;
        last.source = win.source;
      }
    } else {
      merged.push({ ...win });
    }
  }

  return merged.map((win) => {
    const transcript = segments.filter((s) => Number(s.end ?? s.end_sec) >= win.start_sec && Number(s.start ?? s.start_sec) <= win.end_sec);
    return { ...win, transcript, formattedTranscript: formatWindowTranscript(transcript) };
  });
}
