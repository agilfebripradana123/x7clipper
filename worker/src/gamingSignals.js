import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';

const execFileAsync = promisify(execFile);
const root = resolve(new URL('../..', import.meta.url).pathname);

function mergePeaks(peaks) {
  const sorted = [...peaks].sort((a, b) => a.peak_sec - b.peak_sec);
  const groups = [];
  for (const peak of sorted) {
    const last = groups.at(-1);
    if (last && peak.peak_sec - last.peak_sec < 20) {
      if (peak.score > last.score) Object.assign(last, peak);
    } else groups.push({ ...peak });
  }
  return groups.sort((a, b) => b.score - a.score).slice(0, 12);
}

export function extractHeatmapPeaks(heatmap = []) {
  const values = heatmap.map((x) => typeof x === 'number' ? { time: 0, value: x } : x).filter((x) => Number.isFinite(Number(x.value)));
  return mergePeaks(values.filter((x, i) => Number(x.value) >= 0.65 && Number(x.value) >= Number(values[i - 1]?.value ?? -Infinity) && Number(x.value) >= Number(values[i + 1]?.value ?? -Infinity)).map((x) => ({ peak_sec: Number(x.time ?? x.start_time ?? x.timestamp ?? 0), score: Number(x.value), source: 'heatmap' })));
}

export function parseAstatsPeaks(stderr = []) {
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
  return mergePeaks(points.filter((p, i) => p.db - mean >= Math.max(3, sd) && p.db >= (points[i - 1]?.db ?? -Infinity) && p.db >= (points[i + 1]?.db ?? -Infinity)).map((p) => ({ peak_sec: p.time, score: Math.min(1, (p.db - mean) / (3 * sd)), source: 'audio_peak' })));
}

export async function extractAudioPeaks(videoPathOrUrl, { projectId = 'unknown', run = execFileAsync, tmpDir = resolve(root, 'storage/tmp') } = {}) {
  await mkdir(tmpDir, { recursive: true });
  const output = resolve(tmpDir, `project_${projectId}_audio.%(ext)s`);
  try {
    await run(process.env.YTDLP_PATH || 'yt-dlp', ['-f', 'worstaudio', '--no-playlist', '-o', output, videoPathOrUrl], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
    const file = output.replace('%(ext)s', 'm4a');
    const result = await run(process.env.FFMPEG_PATH || 'ffmpeg', ['-i', file, '-af', 'astats=metadata=1:reset=1', '-f', 'null', '-'], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
    return parseAstatsPeaks(result.stderr);
  } finally {
    const files = await import('node:fs/promises');
    for (const name of await files.readdir(tmpDir).catch(() => [])) if (name.startsWith(`project_${projectId}_audio.`)) await unlink(resolve(tmpDir, name)).catch(() => {});
  }
}

export function buildGamingCandidateWindows(peaks = [], segments = []) {
  return peaks.map((peak) => ({ ...peak, start_sec: Math.max(0, peak.peak_sec - 25), end_sec: peak.peak_sec + 15, transcript: segments.filter((s) => Number(s.end ?? s.end_sec) >= peak.peak_sec - 25 && Number(s.start ?? s.start_sec) <= peak.peak_sec + 15) }));
}
