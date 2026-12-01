import test from 'node:test';
import assert from 'node:assert/strict';
import { extractHeatmapPeaks, parseAstatsPeaks, buildGamingCandidateWindows } from '../src/gamingSignals.js';
import { selectGamingMoments } from '../src/ninerouter.js';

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

test('buildGamingCandidateWindows bekerja dengan transkrip ada maupun kosong []', () => {
  const peaks = [{ peak_sec: 50, score: 0.9, source: 'heatmap' }];
  const segments = [
    { start: 10, end: 15, text: 'jauh' },
    { start: 30, end: 36, text: 'setup' },
    { start: 60, end: 64, text: 'reaksi' },
  ];
  const withSub = buildGamingCandidateWindows(peaks, segments);
  assert.equal(withSub[0].start_sec, 25);
  assert.equal(withSub[0].end_sec, 65);
  assert.equal(withSub[0].transcript.length, 2);

  const withoutSub = buildGamingCandidateWindows(peaks, []);
  assert.equal(withoutSub[0].transcript.length, 0);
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
