import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  buildArgs,
  buildFilters,
  buildMultiCutFilter,
  normalizeGamingConfig,
  escapeFilterPath,
  outputDimensions,
  parseProgressPercent,
  renderClip,
  trimRange,
} from '../src/renderer.js';

const CLIP = {
  id: 5,
  start_sec: 10,
  end_sec: 40,
  raw_clip_path: 'D:\\storage\\raw-clips\\clip-5.mp4',
};

test('renderClip subtitle_position seam pakai alignment 5 di batas sambungan', async () => {
  const written = [];
  await renderClip({
    clip: CLIP,
    renderJobId: 77,
    config: {
      trim_start: 0,
      trim_end: 10,
      aspect_ratio: '9:16',
      layout_mode: 'gaming_split',
      gaming: { split_ratio: 0.35, facecam_position: 'top', facecam_box: { x: 0, y: 0, w: 0.3, h: 0.3 } },
      subtitle_position: 'seam',
      subtitle: { enabled: true, font_size: 50 },
    },
    subtitles: [{ start: 0, end: 2, text: 'SEAM' }],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (path, content) => written.push({ path, content }),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=10000000'] }),
  });
  // seam top: 1920 * 0.35 = 672 -> marginV = 672 - 960 = -288
  assert.ok(written[0].content.includes(',5,40,40,-288,1'));
});

test('outputDimensions: mendukung 9:16, 1:1, 3:4, 16:9', () => {
  assert.deepEqual(outputDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(outputDimensions('1:1'), { width: 1080, height: 1080 });
  assert.deepEqual(outputDimensions('3:4'), { width: 1080, height: 1440 });
  assert.deepEqual(outputDimensions('16:9'), { width: 1920, height: 1080 });
});

test('buildFilters memotong horizontal berdasarkan crop_x untuk 9:16, 1:1, dan 3:4', () => {
  const f916 = buildFilters({ aspectRatio: '9:16', cropX: 0.25 });
  assert.ok(f916.includes("crop=w='trunc(ih*9/32)*2'"));
  assert.ok(f916.includes("x='trunc((iw-ih*9/16)*0.25)'"));
  assert.ok(f916.includes('scale=1080:1920'));

  const f11 = buildFilters({ aspectRatio: '1:1', cropX: 0.5 });
  assert.ok(f11.includes('crop=w=ih:h=ih:x=\'trunc((iw-ih)*0.5)\''));
  assert.ok(f11.includes('scale=1080:1080'));

  const f34 = buildFilters({ aspectRatio: '3:4', cropX: 0.75 });
  assert.ok(f34.includes("crop=w='trunc(ih*3/8)*2'"));
  assert.ok(f34.includes("x='trunc((iw-ih*3/4)*0.75)'"));
  assert.ok(f34.includes('scale=1080:1440'));
});

test('buildFilters gaming membuat vstack dimensi genap dan divider', () => {
  const filter = buildFilters({ aspectRatio: '9:16', layoutMode: 'gaming_split', gaming: {
    split_ratio: 0.35, facecam_position: 'top', facecam_box: { x: 0.7, y: 0, w: 0.3, h: 0.3 },
    gameplay_focus: { x: 0.5, y: 0.5, zoom: 1 }, divider_height: 4, divider_color: '#FFE600',
  } });
  assert.ok(filter.includes('split=2[vcam][vgame]'));
  assert.ok(filter.includes('scale=1080:672'));
  assert.ok(filter.includes('scale=1080:1248'));
  assert.ok(filter.includes('vstack=inputs=2'));
  assert.ok(filter.includes('drawbox=x=0:y=670:w=iw:h=4:color=#FFE600:t=fill'));
});

test('buildMultiCutFilter menghasilkan [outv] dan filter gaming memakai [concatenated_v]', () => {
  const cuts = [{ start: 0, end: 5 }, { start: 8, end: 12 }];
  const gamingBase = buildFilters({
    aspectRatio: '9:16',
    layoutMode: 'gaming_split',
    gaming: { split_ratio: 0.35, facecam_box: { x: 0.7, y: 0, w: 0.3, h: 0.3 } },
  });
  const multi = buildMultiCutFilter({ cuts, baseFilterString: gamingBase });
  assert.ok(multi.filterComplex.endsWith('[outv]'));
  assert.ok(multi.filterComplex.includes('[concatenated_v]split=2[vcam][vgame]'));
  assert.ok(!multi.filterComplex.includes('[0:v]split=2'));

  const cropBase = buildFilters({ aspectRatio: '9:16', cropX: 0.5 });
  assert.ok(buildMultiCutFilter({ cuts, baseFilterString: cropBase }).filterComplex.endsWith('[outv]'));
});

test('buildArgs multi-cut memuat -map [outv] dan -map [outa]', () => {
  const args = buildArgs({
    rawClipPath: CLIP.raw_clip_path,
    outputPath: 'out.mp4',
    config: { cuts: [{ start: 0, end: 4 }, { start: 6, end: 10 }], aspect_ratio: '9:16' },
    durationSec: 30,
  });
  assert.ok(args.includes('-map'));
  assert.equal(args[args.indexOf('-map') + 1], '[outv]');
  assert.equal(args[args.lastIndexOf('-map') + 1], '[outa]');
});

test('normalizeGamingConfig meng-clamp nilai malformed dan fallback divider_color', () => {
  const norm = normalizeGamingConfig({
    split_ratio: 9,
    facecam_position: 'diagonal',
    facecam_box: { x: 0.9, y: -1, w: 0.5, h: 9 },
    facecam_focus: { x: -0.2, y: 1.5, zoom: 5 },
    gameplay_focus: { x: -0.5, y: 2, zoom: 10 },
    divider_height: 99,
    divider_color: 'red; rm -rf',
  });
  assert.equal(norm.split_ratio, 0.7);
  assert.equal(norm.facecam_position, 'top');
  assert.equal(norm.facecam_fit, 'cover');
  assert.deepEqual(norm.facecam_box, { w: 0.5, h: 1, x: 0.5, y: 0 });
  assert.deepEqual(norm.facecam_focus, { x: 0, y: 1, zoom: 2.5 });
  assert.deepEqual(norm.gameplay_focus, { x: 0, y: 1, zoom: 2.5 });
  assert.equal(norm.divider_height, 12);
  assert.equal(norm.divider_color, '#FFE600');
});

test('buildFilters gaming facecam_fit contain + split_ratio 0.65 + facecam_box kecil', () => {
  const filter = buildFilters({
    aspectRatio: '9:16',
    layoutMode: 'gaming_split',
    gaming: {
      split_ratio: 0.65,
      facecam_fit: 'contain',
      facecam_box: { x: 0.1, y: 0.1, w: 0.05, h: 0.05 },
    },
  });
  // 1920 * 0.65 = 1248 (genap), gameH = 1920 - 1248 = 672 (genap)
  assert.ok(filter.includes("crop=w='iw*0.05':h='ih*0.05':x='iw*0.1':y='ih*0.1'"));
  assert.ok(filter.includes('scale=1080:1248:force_original_aspect_ratio=decrease:flags=lanczos'));
  assert.ok(filter.includes('pad=1080:1248:(ow-iw)/2:(oh-ih)/2:black'));
  assert.ok(filter.includes('setsar=1,format=yuv420p[cam]'));
  assert.ok(filter.includes('scale=1080:672:flags=lanczos[game]'));
});

test('buildFilters mode blur membuat stack background blur dengan gblur dan eq brightness', () => {
  const filter = buildFilters({ aspectRatio: '9:16', layoutMode: 'blur_bg' });
  assert.ok(filter.includes('split=2[bg][fg]'));
  assert.ok(filter.includes('gblur=sigma=35'));
  assert.ok(filter.includes('eq=brightness=-0.12'));
  assert.ok(filter.includes('overlay=(W-w)/2:(H-h)/2'));
});

test('buildFilters 16:9 letterbox dan escape path Windows untuk subtitle', () => {
  const filter = buildFilters({
    aspectRatio: '16:9',
    assPath: 'D:\\PORTO\\web\\storage\\tmp\\clip-5.ass',
    fontsDir: 'D:\\PORTO\\web\\storage\\fonts',
  });

  assert.ok(filter.startsWith('scale=1920:1080:force_original_aspect_ratio=decrease'));
  assert.ok(filter.includes("subtitles=filename='D\\:/PORTO/web/storage/tmp/clip-5.ass'"));
  assert.ok(filter.includes("fontsdir='D\\:/PORTO/web/storage/fonts'"));
  assert.equal(escapeFilterPath("C:\\a b\\x's.ass"), "C\\:/a b/x\\'s.ass");
});

test('parseProgressPercent membaca out_time_ms dan out_time', () => {
  assert.equal(parseProgressPercent('out_time_ms=15000000', 30), 50);
  assert.equal(parseProgressPercent('out_time_us=30000000', 30), 100);
  assert.equal(parseProgressPercent('out_time=00:00:15.000000', 30), 50);
  assert.equal(parseProgressPercent('out_time_ms=999999999', 30), 100);
  assert.equal(parseProgressPercent('frame=120', 30), null);
  assert.equal(parseProgressPercent('out_time_ms=1000', 0), null);
});

test('trimRange memakai config dan menolak rentang terbalik', () => {
  assert.deepEqual(trimRange({ trim_start: 2.5, trim_end: 18 }, 30), { start: 2.5, end: 18 });
  assert.deepEqual(trimRange({}, 30), { start: 0, end: 30 });
  assert.throws(() => trimRange({ trim_start: 10, trim_end: 5 }, 30), /Rentang trim tidak valid/);
});

test('buildArgs memuat trim, filter, codec, dan progress pipe', () => {
  const args = buildArgs({
    rawClipPath: CLIP.raw_clip_path,
    outputPath: 'out.mp4',
    config: { trim_start: 1.5, trim_end: 11.5, aspect_ratio: '9:16', crop_x: 0.5 },
    durationSec: 30,
  });

  assert.deepEqual(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 2), ['-ss', '1.5']);
  assert.deepEqual(args.slice(args.indexOf('-t'), args.indexOf('-t') + 2), ['-t', '10']);
  assert.equal(args[args.indexOf('-c:v') + 1], 'libx264');
  assert.equal(args[args.indexOf('-crf') + 1], '18');
  assert.equal(args[args.indexOf('-af') + 1], 'loudnorm=I=-14:TP=-1.5:LRA=11');
  assert.equal(args[args.indexOf('-progress') + 1], 'pipe:1');
  assert.equal(args.at(-1), 'out.mp4');
});

test('buildArgs multi-cut membuat concat trim filter kompleks', () => {
  const args = buildArgs({
    rawClipPath: CLIP.raw_clip_path,
    outputPath: 'out.mp4',
    config: {
      cuts: [
        { start: 2, end: 6 },
        { start: 10, end: 15 },
      ],
      aspectRatio: '9:16',
      cropX: 0.5,
    },
    durationSec: 30,
  });

  assert.ok(args.includes('-filter_complex'));
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.ok(fc.includes('trim=start=2:end=6'));
  assert.ok(fc.includes('trim=start=10:end=15'));
  assert.ok(fc.includes('concat=n=2:v=1:a=1'));
  assert.ok(args.includes('-map'));
  assert.equal(args[args.indexOf('-map') + 1], '[outv]');
  assert.equal(args[args.lastIndexOf('-map') + 1], '[outa]');
});

function fakeSpawn({ stdout = [], stderr = '', code = 0 }) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    setImmediate(() => {
      for (const line of stdout) child.stdout.emit('data', Buffer.from(`${line}\n`));
      if (stderr) child.stderr.emit('data', Buffer.from(stderr));
      child.emit('close', code);
    });
    return child;
  };
}

test('renderClip menulis ASS, menjalankan ffmpeg, dan melaporkan progres', async () => {
  const written = [];
  const progress = [];
  const childScripts = [];

  const result = await renderClip({
    clip: CLIP,
    renderJobId: 9,
    config: {
      trim_start: 0,
      trim_end: 10,
      aspect_ratio: '9:16',
      crop_x: 0.5,
      subtitle: { enabled: true, position: 'top', font_size: 40, color: '#FFE066' },
    },
    subtitles: [{ start: 0, end: 2, text: 'Halo' }],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (path, content) => written.push({ path, content }),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=5000000', 'progress=continue', 'out_time_ms=10000000'] }),
    onProgress: (percent) => progress.push(percent),
    ffmpeg: 'ffmpeg',
    argvRecorder: childScripts,
  });

  assert.equal(written.length, 1);
  assert.ok(written[0].path.endsWith('clip-5-render-9.ass'));
  assert.ok(written[0].content.includes('PlayResX: 1080'));
  assert.ok(written[0].content.includes('Alignment,2') === false);
  assert.ok(written[0].content.includes(',8,40,40,160,1'));
  assert.ok(written[0].content.includes('&H0066E0FF'));
  assert.deepEqual(progress, [50, 100]);
  assert.ok(result.outputPath.endsWith('clip-5-render-9.mp4'));
  assert.ok(result.outputUrl.endsWith('clip-5-render-9.mp4'));
  assert.equal(result.durationSec, 10);
});

test('renderClip dengan hook_banner bebas artefak 12)} dan aman terhadap karakter spesial', async () => {
  const written = [];

  await renderClip({
    clip: CLIP,
    renderJobId: 99,
    config: {
      trim_start: 0,
      trim_end: 10,
      aspect_ratio: '9:16',
      subtitle_position: 'top',
      hook_banner: {
        enabled: true,
        text: "KUTIP: 'HOOK' %VIRAL% & {TEST:123} \\N \\pos(100,200)",
      },
      subtitle: { enabled: true, position: 'top', font_size: 40, color: '#FFFFFF' },
    },
    subtitles: [{ start: 0, end: 3, text: "SUBTITLE {RUSAK} \\pos(50,50) 'TEST': 100%" }],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (path, content) => written.push({ path, content }),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=10000000'] }),
  });

  const assText = written[0].content;
  // Pastikan tidak ada artefak "12)}" atau kurung kurawal bocor
  assert.ok(!assText.includes('12)}'));
  assert.ok(!assText.includes('{TEST'));
  assert.ok(assText.includes('{\\an5\\pos(540,269)}'));
  // Style top dengan banner harus memiliki MarginV 340
  assert.ok(assText.includes(',8,40,40,340,1'));
});

test('renderClip membedakan Fontname antara hook_font dan subtitle_font serta escape fontsdir Windows', async () => {
  const written = [];
  const oldFont = process.env.SUBTITLE_FONT;
  delete process.env.SUBTITLE_FONT;

  try {
    await renderClip({
      clip: CLIP,
      renderJobId: 101,
      config: {
        trim_start: 0,
        trim_end: 5,
        aspect_ratio: '9:16',
        hook_font: 'anton',
        subtitle_font: 'poppins',
        hook_banner: { enabled: true, text: 'BANNER ANTON' },
        subtitle: { enabled: true, position: 'bottom', font_size: 64, color: '#FFFFFF' },
      },
      subtitles: [{ start: 0, end: 2, text: 'SUBTITLE POPPINS' }],
      outputDir: 'D:\\temp\\exports',
      tempDir: 'D:\\temp\\tmp',
      makeDir: async () => {},
      write: async (path, content) => written.push({ path, content }),
      remove: async () => {},
      spawnFn: fakeSpawn({ stdout: ['out_time_ms=5000000'] }),
    });

    const ass = written[0].content;
    // Poppins scaleFactor 1.762 -> Math.round(64 * 1.762) = 113
    assert.ok(ass.includes('Style: Default,Poppins Black,113'));
    // Anton scaleFactor 1.7334 -> Math.round(56 * 1.7334) = 97
    assert.ok(ass.includes('Style: Banner,Anton,97'));
    assert.ok(ass.includes('ScaledBorderAndShadow: yes'));
    assert.ok(ass.includes('WrapStyle: 0'));

    // Verifikasi escaping fontsdir Windows D:\... -> D\:/...
    const filter = buildFilters({
      aspectRatio: '9:16',
      assPath: 'D:\\storage\\tmp\\test.ass',
      fontsDir: 'D:\\storage\\fonts',
    });
    assert.ok(filter.includes("fontsdir='D\\:/storage/fonts'"));
  } finally {
    if (oldFont !== undefined) process.env.SUBTITLE_FONT = oldFont;
  }
});

test('renderClip menulis ASS dengan PlayRes dinamis dan kalibrasi metrik font untuk semua aspect ratio', async () => {
  const ratios = ['9:16', '1:1', '3:4', '16:9'];
  const expectedDims = {
    '9:16': { w: 1080, h: 1920 },
    '1:1': { w: 1080, h: 1080 },
    '3:4': { w: 1080, h: 1440 },
    '16:9': { w: 1920, h: 1080 },
  };

  for (const ar of ratios) {
    const written = [];
    await renderClip({
      clip: CLIP,
      renderJobId: 200,
      config: {
        trim_start: 0,
        trim_end: 5,
        aspect_ratio: ar,
        hook_font: 'anton',
        subtitle_font: 'montserrat',
        hook_banner: { enabled: true, text: 'HOOK' },
        subtitle: { enabled: true, position: 'bottom', font_size: 64 },
      },
      subtitles: [{ start: 0, end: 2, text: 'TEKS' }],
      outputDir: 'D:\\temp\\exports',
      tempDir: 'D:\\temp\\tmp',
      makeDir: async () => {},
      write: async (path, content) => written.push({ path, content }),
      remove: async () => {},
      spawnFn: fakeSpawn({ stdout: ['out_time_ms=5000000'] }),
    });

    const ass = written[0].content;
    const { w, h } = expectedDims[ar];
    assert.ok(ass.includes(`PlayResX: ${w}`));
    assert.ok(ass.includes(`PlayResY: ${h}`));
    assert.ok(ass.includes('ScaledBorderAndShadow: yes'));
    assert.ok(ass.includes('WrapStyle: 0'));

    // Montserrat scaleFactor 1.562: Math.round((w / 1080) * 64 * 1.562)
    const expectedSubSize = Math.round((w / 1080) * 64 * 1.562);
    assert.ok(ass.includes(`Style: Default,Montserrat ExtraBold,${expectedSubSize}`));

    // Anton scaleFactor 1.7334: Math.round((w / 1080) * 56 * 1.7334)
    const expectedBannerSize = Math.round((w / 1080) * 56 * 1.7334);
    assert.ok(ass.includes(`Style: Banner,Anton,${expectedBannerSize}`));
  }
});

test('renderClip menormalisasi subtitle bertumpuk dan membuang subtitle 5 detik terakhir', async () => {
  const written = [];
  await renderClip({
    clip: { ...CLIP, start_sec: 0, end_sec: 20 },
    renderJobId: 12,
    config: { trim_start: 0, trim_end: 20, aspect_ratio: '9:16', subtitle: { enabled: true } },
    subtitles: [
      { start: 8.0, end: 10.0, text: 'Pertama' },
      { start: 8.1, end: 10.0, text: 'Kedua' },
      { start: 8.2, end: 12.0, text: 'Ketiga' },
      { start: 16.0, end: 19.0, text: 'Dibuang' },
    ],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (path, content) => written.push({ path, content }),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=20000000'] }),
  });

  const dialogues = written[0].content.split('\n')
    .filter((line) => line.startsWith('Dialogue: 0'));
  assert.equal(dialogues.length, 3);
  assert.ok(dialogues.every((line) => !line.includes('DIBUANG')));
  for (let i = 1; i < dialogues.length; i++) {
    const previous = dialogues[i - 1].split(',');
    const current = dialogues[i].split(',');
    assert.ok(previous[2] <= current[1], 'ASS cue overlap remains');
  }
});

test('renderClip tanpa subtitle tidak menulis ASS', async () => {
  const written = [];

  await renderClip({
    clip: CLIP,
    renderJobId: 10,
    config: { aspect_ratio: '16:9', subtitle: { enabled: false } },
    subtitles: [{ start: 0, end: 2, text: 'Halo' }],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (...args) => written.push(args),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=30000000'] }),
  });

  assert.equal(written.length, 0);
});

test('renderClip melempar error dengan baris penyebab asli saat ffmpeg exit non-zero', async () => {
  await assert.rejects(
    renderClip({
      clip: CLIP,
      renderJobId: 11,
      config: { aspect_ratio: '16:9' },
      subtitles: [],
      outputDir: 'D:\\temp\\exports',
      tempDir: 'D:\\temp\\tmp',
      makeDir: async () => {},
      write: async () => {},
      remove: async () => {},
      spawnFn: fakeSpawn({
        stderr: '[Parsed_crop_6 @ 0000] Unknown function in clamp\nConversion failed!',
        code: 1,
      }),
    }),
    /FFmpeg gagal \(exit 1\): \[Parsed_crop_6 @ 0000\] Unknown function in clamp/,
  );
});

test('renderClip memetakan ulang subtitle untuk multi-cut tanpa bertumpuk atau hilang di akhir', async () => {
  const written = [];
  await renderClip({
    clip: { ...CLIP, start_sec: 0, end_sec: 20 },
    renderJobId: 13,
    config: {
      cuts: [
        { start: 2, end: 5, active: true },
        { start: 10, end: 19, active: true },
      ],
      aspect_ratio: '9:16',
      subtitle: { enabled: true },
    },
    subtitles: [
      { start: 0.5, end: 1.5, text: 'Dibuang awal' },
      { start: 2.0, end: 4.5, text: 'Bagian satu' },
      { start: 6.0, end: 8.0, text: 'Dibuang tengah' },
      { start: 10.0, end: 13.5, text: 'Bagian dua' },
      { start: 16.0, end: 18.5, text: 'Lima detik akhir' },
    ],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (path, content) => written.push({ path, content }),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=12000000'] }),
  });

  const dialogues = written[0].content.split('\n').filter((l) => l.startsWith('Dialogue: 0'));
  assert.equal(dialogues.length, 2);
  assert.ok(dialogues[0].includes(',0:00:00.00,0:00:02.50,'));
  assert.ok(dialogues[0].includes('BAGIAN SATU'));
  assert.ok(dialogues[1].includes(',0:00:03.00,0:00:06.50,'));
  assert.ok(dialogues[1].includes('BAGIAN DUA'));
});

test('buildFilters gaming left membuat hstack=inputs=2, camW/gameW genap, dan drawbox vertikal', () => {
  const filter = buildFilters({
    aspectRatio: '9:16',
    layoutMode: 'gaming_split',
    gaming: {
      split_ratio: 0.35,
      facecam_position: 'left',
      facecam_box: { x: 0.7, y: 0, w: 0.3, h: 0.3 },
      gameplay_focus: { x: 0.5, y: 0.5, zoom: 1 },
      divider_height: 4,
      divider_color: '#FFE600',
    },
  });
  // 1080 * 0.35 = 378 (even), gameW = 1080 - 378 = 702 (even)
  assert.ok(filter.includes('scale=378:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=378:1920,setsar=1,format=yuv420p[cam]'));
  assert.ok(filter.includes('scale=702:1920:flags=lanczos[game]'));
  assert.ok(filter.includes('[cam][game]hstack=inputs=2'));
  assert.ok(filter.includes('drawbox=x=376:y=0:w=4:h=1920:color=#FFE600:t=fill'));
});

test('buildFilters gaming facecam_focus zoom > 1 mem-crop area lebih sempit di dalam facecam_box', () => {
  const filter = buildFilters({
    aspectRatio: '9:16',
    layoutMode: 'gaming_split',
    gaming: {
      split_ratio: 0.35,
      facecam_position: 'top',
      facecam_box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
      facecam_focus: { x: 0.6, y: 0.4, zoom: 1.5 },
    },
  });
  assert.ok(filter.includes("crop=w='iw*0.4':h='ih*0.4':x='iw*0.1':y='ih*0.1',crop=w='iw/1.5':h='ih/1.5':x='clip(iw*0.6-ow/2,0,iw-ow)':y='clip(ih*0.4-oh/2,0,ih-oh)'"));
});

test('renderClip menerapkan subtitle_font_size, hook_font_size, max_width, subtitle_pos, hook_pos', async () => {
  const written = [];
  await renderClip({
    clip: CLIP,
    renderJobId: 201,
    config: {
      trim_start: 0,
      trim_end: 5,
      aspect_ratio: '9:16',
      subtitle_font_size: 110,
      hook_font_size: 120,
      subtitle_max_width: 0.30,
      hook_max_width: 0.35,
      subtitle_pos: { x: 0.35, y: 0.75 },
      hook_pos: { x: 0.5, y: 0.12 },
      hook_banner: { enabled: true, text: 'HOOK BANNER PANJANG SEKALI' },
      subtitle: { enabled: true },
    },
    subtitles: [{ start: 0, end: 2, text: 'INI ADALAH SUBTITLE YANG PANJANG' }],
    outputDir: 'D:\\temp\\exports',
    tempDir: 'D:\\temp\\tmp',
    makeDir: async () => {},
    write: async (path, content) => written.push({ path, content }),
    remove: async () => {},
    spawnFn: fakeSpawn({ stdout: ['out_time_ms=5000000'] }),
  });

  const ass = written[0].content;
  assert.ok(ass.includes('{\\an5\\pos(378,1440)}'));
  assert.ok(ass.includes('{\\an5\\pos(540,230)}'));
  assert.ok(ass.includes('\\N'));
});
