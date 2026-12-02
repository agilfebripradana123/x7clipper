import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHeatmapPeaks,
  extractTranscriptPeaks,
  buildAudioSampleRanges,
  mergePeaks,
  parseAstatsPeaks,
  buildGamingCandidateWindows,
  getMaxGamingCandidates,
} from '../src/gamingSignals.js';
import { selectGamingMoments } from '../src/ninerouter.js';
import { analyzeProject } from '../src/consumer.js';
import { deduplicateClips } from '../src/validator.js';

test('extractHeatmapPeaks menggabungkan puncak berjarak < 20s dan filter >= 0.65', () => {
  const heatmap = [
    { start_time: 10, value: 0.4 },
    { start_time: 30, value: 0.72 },
    { start_time: 40, value: 0.88 },
    { start_time: 45, value: 0.75 },
    { start_time: 90, value: 0.91 },
  ];
  const peaks = extractHeatmapPeaks(heatmap);
  assert.equal(peaks.length, 2);
  assert.equal(peaks[0].peak_sec, 90);
  assert.equal(peaks[1].peak_sec, 40);
  assert.equal(peaks[1].score, 0.88);
  assert.equal(peaks[0].source, 'heatmap');
});

test('mergePeaks memakai batas kandidat sesuai durasi dan gap 60s untuk VOD panjang', () => {
  const peaks = Array.from({ length: 20 }, (_, i) => ({ peak_sec: i * 70, score: i }));
  assert.equal(getMaxGamingCandidates(1800), 12);
  assert.equal(getMaxGamingCandidates(1801), 18);
  assert.equal(getMaxGamingCandidates(5401), 25);
  assert.equal(mergePeaks(peaks, { durationSec: 2000 }).length, 18);
  assert.equal(mergePeaks([{ peak_sec: 100, score: 1 }, { peak_sec: 150, score: 2 }], { durationSec: 2000 }).length, 1);
});

test('extractTranscriptPeaks deteksi burst reaksi tanpa audio', () => {
  const peaks = extractTranscriptPeaks([
    { start: 30, end: 32, text: 'GILA OMG!!!' },
    { start: 34, end: 36, text: 'CLUTCH BRO' },
  ], 100);
  assert.equal(peaks[0].source, 'transcript_burst');
  assert.equal(peaks[0].peak_sec, 37.5);
});

test('buildAudioSampleRanges membuat 6 blok 600s tersebar untuk VOD > 45 menit', () => {
  const ranges = buildAudioSampleRanges(3600);
  assert.equal(ranges.length, 6);
  assert.deepEqual(ranges.map((r) => r.endSec - r.startSec), [600, 600, 600, 600, 600, 360]);
  assert.deepEqual(ranges.map((r) => r.startSec), [360, 936, 1512, 2088, 2664, 3240]);
});

test('deduplicateClips membuang overlap > 50% tanpa memangkas ke 5 klip', () => {
  const clips = Array.from({ length: 7 }, (_, i) => ({
    title: `Clip ${i}`,
    start_sec: i * 100,
    end_sec: i * 100 + 40,
    viral_score: 80 + i,
  }));
  clips.push({ title: 'Overlap', start_sec: 105, end_sec: 145, viral_score: 70 });
  const deduped = deduplicateClips(clips);
  assert.equal(deduped.length, 7);
  assert.equal(deduped.some((c) => c.title === 'Overlap'), false);
});

test('parseAstatsPeaks mendeteksi lonjakan dB dari log FFmpeg dan dedup < 20s', () => {
  const stderr = [
    'frame:1 pts_time:1.0 RMS level: -30.0',
    'frame:2 pts_time:2.0 RMS level: -29.5',
    'frame:3 pts_time:3.0 RMS level: -30.5',
    'frame:4 pts_time:10.0 RMS level: -12.0',
    'frame:5 pts_time:18.0 RMS level: -15.0',
    'frame:6 pts_time:45.0 RMS level: -10.0',
  ].join('\n');
  const peaks = parseAstatsPeaks(stderr);
  assert.equal(peaks.length, 2);
  assert.equal(peaks[0].peak_sec, 45);
  assert.equal(peaks[1].peak_sec, 10);
  assert.equal(peaks[0].source, 'audio_peak');
});

test('buildGamingCandidateWindows jendela [-90s, +90s], clamp durationSec, [PAUSE Xs], dan merge overlap', () => {
  const peaks = [
    { peak_sec: 100, score: 0.9, source: 'heatmap' },
    { peak_sec: 140, score: 0.7, source: 'heatmap' },
  ];
  const segments = [
    { id: 'S1', start: 10, end: 15, text: 'jauh' },
    { id: 'S2', start: 30, end: 36, text: 'setup' },
    { id: 'S3', start: 37, end: 40, text: 'reaksi' },
  ];
  const withSub = buildGamingCandidateWindows(peaks, segments, { durationSec: 180 });
  assert.equal(withSub.length, 1);
  assert.equal(withSub[0].start_sec, 10);
  assert.equal(withSub[0].end_sec, 180);
  assert.equal(withSub[0].transcript.length, 3);
  assert.match(withSub[0].formattedTranscript, /\[S2\|30\] setup \[PAUSE 1\.0s\] \[S3\|37\] reaksi/);

  const withoutSub = buildGamingCandidateWindows([{ peak_sec: 50, score: 0.9, source: 'heatmap' }], []);
  assert.equal(withoutSub[0].start_sec, 0);
  assert.equal(withoutSub[0].end_sec, 140);
  assert.equal(withoutSub[0].transcript.length, 0);
  assert.equal(withoutSub[0].formattedTranscript, '');
});

test('selectGamingMoments batching kandidat > 10 dan hasil > 5 klip', async () => {
  let calls = 0;
  const fetchFn = async () => ({ ok: true, text: async () => {
    calls++;
    return JSON.stringify({ choices: [{ message: { content: JSON.stringify({ clips: Array.from({ length: 3 }, (_, i) => ({ title: `C${calls}-${i}`, start_sec: i * 20, end_sec: i * 20 + 20 })) }) } }] });
  } });
  const res = await selectGamingMoments(Array.from({ length: 11 }, (_, i) => ({ peak_sec: i * 100, score: 1, source: 'heatmap', start_sec: i * 100, end_sec: i * 100 + 20 })), { baseUrl: 'http://localhost:20128/v1', apiKey: 'k', model: 'm', fetchFn });
  assert.equal(calls, 2);
  assert.equal(res.clips.length, 6);
});

test('selectGamingMoments kirim payload dan parse output JSON', async () => {
  let sentBody;
  const fetchFn = async (_url, opts) => {
    sentBody = JSON.parse(opts.body);
    return {
      ok: true,
      text: async () => JSON.stringify({
        choices: [{
          message: {
            content: '```json\n{"clips":[{"moment_type":"CLUTCH","title":"1v4 Ace","hook_text":"GILA 1V4","viral_score":95,"suggested_caption":"Auto panik #valorant #gaming #fyp","start_sec":35,"end_sec":60}]}\n```',
          },
        }],
      }),
    };
  };
  const res = await selectGamingMoments(
    [{ peak_sec: 50, score: 0.9, source: 'heatmap', start_sec: 25, end_sec: 65, transcript: [] }],
    { baseUrl: 'http://localhost:20128/v1', apiKey: 'k', model: 'm', fetchFn },
  );
  assert.match(sentBody.messages[0].content, /CLUTCH\s*\|\s*RAGE/);
  assert.equal(res.clips.length, 1);
  assert.equal(res.clips[0].moment_type, 'CLUTCH');
});
