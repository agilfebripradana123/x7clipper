/**
 * Final render: trim -> crop/scale (16:9 atau 9:16 berbasis crop_x) -> burn-in ASS.
 * Semua posisi dalam rasio 0..1 supaya konsisten dengan preview browser.
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, unlink, access } from 'node:fs/promises';
import { resolve, relative, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toAss, assColour, assTime, subtitleLayout, sanitizeAssText, remapSubtitlesToCuts, normalizeSubtitleStyle } from './subtitleShift.js';
import { getFontNameFromFile, resolveFontName, getFontScaleFactor } from './fonts.js';
import { resolveOverlayPos, defaultSubtitlePos, defaultHookPos, resolveOverlaySize, resolveOverlayWidth } from './overlayGeometry.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const defaultOutputDir = resolve(projectRoot, 'storage/exports');
const defaultTempDir = resolve(projectRoot, 'storage/tmp');
const defaultFontsDir = resolve(projectRoot, 'storage/fonts');
const defaultMusicDir = resolve(projectRoot, 'storage/music');

const ALIGNMENT = { bottom: 2, middle: 5, top: 8 };

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function seconds(value) {
  return Number(Number(value).toFixed(3));
}

export function normalizeGamingConfig(gaming = {}) {
  const source = gaming && typeof gaming === 'object' ? gaming : {};
  const boxSource = source.facecam_box && typeof source.facecam_box === 'object' ? source.facecam_box : {};
  const focusSource = source.gameplay_focus && typeof source.gameplay_focus === 'object' ? source.gameplay_focus : {};
  const camFocusSource = source.facecam_focus && typeof source.facecam_focus === 'object' ? source.facecam_focus : {};
  const w = clamp(Number(boxSource.w) || 0.04, 0.04, 1);
  const h = clamp(Number(boxSource.h) || 0.04, 0.04, 1);
  const validPositions = ['top', 'bottom', 'left', 'right'];
  const facecam_position = validPositions.includes(source.facecam_position) ? source.facecam_position : 'top';
  const facecam_fit = source.facecam_fit === 'contain' ? 'contain' : 'cover';
  return {
    ...source,
    split_ratio: clamp(Number(source.split_ratio) || 0.35, 0.15, 0.70),
    facecam_position,
    facecam_fit,
    facecam_box: {
      w, h,
      x: clamp(Number(boxSource.x) || 0, 0, 1 - w),
      y: clamp(Number(boxSource.y) || 0, 0, 1 - h),
    },
    facecam_focus: {
      x: clamp(Number(camFocusSource.x ?? 0.5), 0, 1),
      y: clamp(Number(camFocusSource.y ?? 0.5), 0, 1),
      zoom: clamp(Number(camFocusSource.zoom ?? 1), 1.0, 2.5),
    },
    gameplay_focus: {
      x: clamp(Number(focusSource.x) || 0.5, 0, 1),
      y: clamp(Number(focusSource.y) || 0.5, 0, 1),
      zoom: clamp(Number(focusSource.zoom) || 1, 1, 2.5),
    },
    divider_height: Math.round(clamp(Number(source.divider_height) || 0, 0, 12)),
    divider_color: /^#[0-9A-Fa-f]{6}$/.test(source.divider_color) ? source.divider_color : '#FFE600',
  };
}

/** Dimensi output; font ASS memakai PlayRes yang sama agar ukuran konsisten. */
export function outputDimensions(aspectRatio) {
  switch (aspectRatio) {
    case '1:1':
      return { width: 1080, height: 1080 };
    case '3:4':
      return { width: 1080, height: 1440 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '9:16':
    default:
      return { width: 1080, height: 1920 };
  }
}

/** Escape path untuk opsi filter FFmpeg (Windows: `C\:/dir/file.ass`). */
export function escapeFilterPath(path) {
  return String(path).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export function buildFilters({
  aspectRatio = '9:16',
  cropX = 0,
  layoutMode = 'crop',
  gaming = null,
  assPath = null,
  fontsDir = defaultFontsDir,
}) {
  const x = clamp(Number(cropX) || 0, 0, 1);
  const dims = outputDimensions(aspectRatio);
  const isBlur = layoutMode === 'blur' || layoutMode === 'blur_bg';

  let chain;
  if (layoutMode === 'gaming_split') {
    const safeGaming = normalizeGamingConfig(gaming);
    const ratio = safeGaming.split_ratio;
    const isHorizontal = safeGaming.facecam_position === 'left' || safeGaming.facecam_position === 'right';
    const camW = isHorizontal ? Math.floor((dims.width * ratio) / 2) * 2 : dims.width;
    const gameW = isHorizontal ? dims.width - camW : dims.width;
    const camH = isHorizontal ? dims.height : Math.floor((dims.height * ratio) / 2) * 2;
    const gameH = isHorizontal ? dims.height : dims.height - camH;
    const box = safeGaming.facecam_box;
    const camFocus = safeGaming.facecam_focus;
    const camFocusCrop = camFocus.zoom > 1
      ? `,crop=w='iw/${camFocus.zoom}':h='ih/${camFocus.zoom}':x='clip(iw*${camFocus.x}-ow/2,0,iw-ow)':y='clip(ih*${camFocus.y}-oh/2,0,ih-oh)'`
      : '';
    const camFilter = safeGaming.facecam_fit === 'contain'
      ? `[vcam]crop=w='iw*${box.w}':h='ih*${box.h}':x='iw*${box.x}':y='ih*${box.y}'${camFocusCrop},scale=${camW}:${camH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${camW}:${camH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p[cam]`
      : `[vcam]crop=w='iw*${box.w}':h='ih*${box.h}':x='iw*${box.x}':y='ih*${box.y}'${camFocusCrop},scale=${camW}:${camH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${camW}:${camH},setsar=1,format=yuv420p[cam]`;
    const focus = safeGaming.gameplay_focus;
    const zoom = focus.zoom;
    const gameWExpr = `min(iw,ih*${gameW}/${gameH})/${zoom}`;
    const gameHExpr = `min(ih,iw*${gameH}/${gameW})/${zoom}`;
    const gameFilter = `[vgame]crop=w='${gameWExpr}':h='${gameHExpr}':x='clip(iw*${focus.x}-ow/2,0,iw-ow)':y='clip(ih*${focus.y}-oh/2,0,ih-oh)',scale=${gameW}:${gameH}:flags=lanczos[game]`;
    const divH = safeGaming.divider_height;
    let stack;
    let div = '';
    if (isHorizontal) {
      const isLeft = safeGaming.facecam_position === 'left';
      stack = isLeft ? '[cam][game]hstack=inputs=2' : '[game][cam]hstack=inputs=2';
      const seamX = (isLeft ? camW : gameW) - Math.floor(divH / 2);
      div = divH > 0 ? `,drawbox=x=${seamX}:y=0:w=${divH}:h=${dims.height}:color=${safeGaming.divider_color}:t=fill` : '';
    } else {
      const isBottom = safeGaming.facecam_position === 'bottom';
      stack = isBottom ? '[game][cam]vstack=inputs=2' : '[cam][game]vstack=inputs=2';
      const divY = (isBottom ? gameH : camH) - Math.floor(divH / 2);
      div = divH > 0 ? `,drawbox=x=0:y=${divY}:w=iw:h=${divH}:color=${safeGaming.divider_color}:t=fill` : '';
    }
    chain = `[0:v]split=2[vcam][vgame];${camFilter};${gameFilter};${stack}${div}`;
  } else if (isBlur) {
    chain = `[0:v]split=2[bg][fg];` +
      `[bg]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${dims.width}:${dims.height},gblur=sigma=35,eq=brightness=-0.12[bg_blur];` +
      `[fg]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease:flags=lanczos[fg_scaled];` +
      `[bg_blur][fg_scaled]overlay=(W-w)/2:(H-h)/2`;
  } else if (aspectRatio === '16:9') {
    chain = 'scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2';
  } else if (aspectRatio === '1:1') {
    chain = `crop=w=ih:h=ih:x='trunc((iw-ih)*${x})':y=0,scale=1080:1080:flags=lanczos`;
  } else if (aspectRatio === '3:4') {
    chain = `crop=w='trunc(ih*3/8)*2':h=ih:x='trunc((iw-ih*3/4)*${x})':y=0,scale=1080:1440:flags=lanczos`;
  } else {
    // Default 9:16
    chain = `crop=w='trunc(ih*9/32)*2':h=ih:x='trunc((iw-ih*9/16)*${x})':y=0,scale=1080:1920:flags=lanczos`;
  }

  if (!assPath) return chain;
  const escapedAss = escapeFilterPath(assPath);
  const escapedFonts = fontsDir ? escapeFilterPath(fontsDir) : null;
  const subFilter = escapedFonts
    ? `subtitles=filename='${escapedAss}':fontsdir='${escapedFonts}'`
    : `subtitles=filename='${escapedAss}'`;

  return `${chain},${subFilter}`;
}

/** Baris `-progress pipe:1` FFmpeg -> persen 0..100 (null kalau bukan baris progres). */
export function parseProgressPercent(line, durationSec) {
  if (!(durationSec > 0)) return null;
  const text = String(line).trim();

  const micros = /^out_time_(?:ms|us)=(\d+)$/.exec(text);
  if (micros) return clamp(Math.round((Number(micros[1]) / 1_000_000 / durationSec) * 100), 0, 100);

  const clock = /^out_time=(\d+):(\d{2}):(\d+(?:\.\d+)?)$/.exec(text);
  if (clock) {
    const sec = Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    return clamp(Math.round((sec / durationSec) * 100), 0, 100);
  }

  return null;
}

export function parseCuts(config, durationSec) {
  if (Array.isArray(config.cuts) && config.cuts.length > 0) {
    const validCuts = config.cuts
      .filter((c) => c.active !== false)
      .map((c) => ({
        start: clamp(Number(c.start ?? 0), 0, durationSec),
        end: clamp(Number(c.end ?? durationSec), 0, durationSec),
      }))
      .filter((c) => c.end > c.start)
      .sort((a, b) => a.start - b.start);

    if (validCuts.length > 0) return validCuts;
  }
  const single = trimRange(config, durationSec);
  return [single];
}

export function trimRange(config, durationSec) {
  const start = clamp(Number(config.trim_start ?? 0), 0, Math.max(0, durationSec - 0.05));
  const end = clamp(Number(config.trim_end ?? durationSec), 0, durationSec);
  if (!(end > start)) throw new RangeError(`Rentang trim tidak valid: ${start}..${end}`);
  return { start: seconds(start), end: seconds(end) };
}

export function buildMultiCutFilter({ cuts, baseFilterString }) {
  const n = cuts.length;
  if (n <= 1) return baseFilterString;

  // Tiap segmen: trim video & audio
  const lines = [];
  const concatInputs = [];

  for (let i = 0; i < n; i++) {
    const { start, end } = cuts[i];
    lines.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${i}]`);
    lines.push(`[0:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${i}]`);
    concatInputs.push(`[v${i}][a${i}]`);
  }

  lines.push(`${concatInputs.join('')}concat=n=${n}:v=1:a=1[concatenated_v][concatenated_a]`);
  lines.push(`[concatenated_a]loudnorm=I=-14:TP=-1.5:LRA=11[outa]`);

  // Sambungkan visual processing (crop, blur, subtitle) ke concatenated_v
  let vProcess = baseFilterString;
  if (vProcess.startsWith('[0:v]')) {
    vProcess = vProcess.replace('[0:v]', '[concatenated_v]');
  } else {
    vProcess = `[concatenated_v]${vProcess}`;
  }
  if (!vProcess.endsWith('[outv]')) {
    vProcess = `${vProcess}[outv]`;
  }
  lines.push(vProcess);

  return { filterComplex: lines.join(';'), hasAudioOut: true };
}

/** Whitelist path BGM hanya di dalam storage/music dengan ekstensi audio valid. */
export function resolveBgmPath(bgmFile, musicDir = defaultMusicDir) {
  if (!bgmFile || typeof bgmFile !== 'string') return null;
  const trimmed = bgmFile.trim();
  if (!trimmed) return null;
  const candidate = resolve(musicDir, trimmed);
  const rel = relative(musicDir, candidate);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('Path BGM di luar direktori storage/music yang diizinkan');
  }
  if (!/\.(mp3|wav|aac|m4a|ogg|flac)$/i.test(candidate)) {
    throw new Error('Ekstensi file BGM tidak didukung');
  }
  return candidate;
}

export function buildArgs({ rawClipPath, outputPath, config = {}, assPath = null, durationSec, fontsDir = defaultFontsDir, bgmPath = null, hasVideoAudio = true }) {
  const cuts = parseCuts(config, durationSec);
  const baseFilter = buildFilters({
    aspectRatio: config.aspect_ratio,
    cropX: config.crop_x,
    layoutMode: config.layout_mode,
    gaming: config.gaming,
    assPath,
    fontsDir,
  });

  const bgmVolume = clamp(Number(config.bgm_volume ?? config.bgm?.volume ?? 0.25) || 0.25, 0, 1);
  const bgmDucking = config.bgm_ducking ?? config.bgm?.ducking ?? true;

  if (cuts.length > 1) {
    const multi = buildMultiCutFilter({ cuts, baseFilterString: baseFilter });
    if (!bgmPath) {
      return [
        '-y',
        '-i', rawClipPath,
        '-filter_complex', multi.filterComplex,
        '-map', '[outv]',
        '-map', '[outa]',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '18',
        '-c:a', 'aac',
        '-movflags', '+faststart',
        '-progress', 'pipe:1',
        '-nostats',
        outputPath,
      ];
    }

    const totalSec = seconds(cuts.reduce((sum, c) => sum + (c.end - c.start), 0));
    const bgmChain = `[1:a]atrim=0:${totalSec},asetpts=PTS-STARTPTS,volume=${bgmVolume}[bgm]`;
    const audioMix = hasVideoAudio
      ? (bgmDucking
        ? `${bgmChain};[outa]asplit=2[main_sc][main_mix];[bgm][main_sc]sidechaincompress=threshold=0.02:ratio=6:attack=200:release=1000[bgm_ducked];[main_mix][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2[final_a]`
        : `${bgmChain};[outa][bgm]amix=inputs=2:duration=first:dropout_transition=2[final_a]`)
      : `[1:a]atrim=0:${totalSec},asetpts=PTS-STARTPTS,volume=${bgmVolume}[final_a]`;

    return [
      '-y',
      '-i', rawClipPath,
      '-stream_loop', '-1',
      '-i', bgmPath,
      '-filter_complex', `${multi.filterComplex};${audioMix}`,
      '-map', '[outv]',
      '-map', '[final_a]',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-c:a', 'aac',
      '-movflags', '+faststart',
      '-progress', 'pipe:1',
      '-nostats',
      outputPath,
    ];
  }

  const { start, end } = cuts[0];
  const clipDur = seconds(end - start);
  const isComplex = baseFilter.includes(';') || baseFilter.includes('[');

  if (!bgmPath) {
    const filterFlag = isComplex ? '-filter_complex' : '-vf';
    return [
      '-y',
      '-ss', String(start),
      '-t', String(clipDur),
      '-i', rawClipPath,
      filterFlag, baseFilter,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-c:a', 'aac',
      '-movflags', '+faststart',
      '-progress', 'pipe:1',
      '-nostats',
      outputPath,
    ];
  }

  let vFilter = baseFilter;
  if (!vFilter.startsWith('[0:v]')) vFilter = `[0:v]${vFilter}`;
  if (!vFilter.endsWith('[outv]')) vFilter = `${vFilter}[outv]`;

  const bgmChain = `[1:a]atrim=0:${clipDur},asetpts=PTS-STARTPTS,volume=${bgmVolume}[bgm]`;
  const audioMix = hasVideoAudio
    ? (bgmDucking
      ? `[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[main_a];${bgmChain};[main_a]asplit=2[main_sc][main_mix];[bgm][main_sc]sidechaincompress=threshold=0.02:ratio=6:attack=200:release=1000[bgm_ducked];[main_mix][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2[outa]`
      : `[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[main_a];${bgmChain};[main_a][bgm]amix=inputs=2:duration=first:dropout_transition=2[outa]`)
    : `[1:a]atrim=0:${clipDur},asetpts=PTS-STARTPTS,volume=${bgmVolume}[outa]`;

  return [
    '-y',
    '-ss', String(start),
    '-t', String(clipDur),
    '-i', rawClipPath,
    '-stream_loop', '-1',
    '-i', bgmPath,
    '-filter_complex', `${vFilter};${audioMix}`,
    '-map', '[outv]',
    '-map', '[outa]',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '18',
    '-c:a', 'aac',
    '-movflags', '+faststart',
    '-progress', 'pipe:1',
    '-nostats',
    outputPath,
  ];
}

function runFfmpeg(ffmpeg, args, { spawnFn = spawn, totalSec, onProgress = () => {} }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawnFn(ffmpeg, args);
    let stderrTail = '';
    let buffer = '';
    console.log(`[renderer] ffmpeg args: ${JSON.stringify(args)}`);

    child.stdout?.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const percent = parseProgressPercent(line, totalSec);
        if (percent !== null) onProgress(percent);
      }
    });

    child.stderr?.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-6000);
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      const lines = stderrTail.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const causeLines = lines.filter((l) => /(Error|Invalid|Cannot|No such|Unknown|\[Parsed_|\[AVFilterGraph|\[vf#|\[fc#)/i.test(l));
      const detail = (causeLines.length > 0 ? causeLines.slice(-6) : lines.slice(-10)).join(' | ') || 'tanpa pesan';
      console.error(`[renderer] FFmpeg gagal (exit ${code}). Detail:\n${lines.slice(-15).join('\n')}`);
      reject(new Error(`FFmpeg gagal (exit ${code}): ${detail}`));
    });
  });
}

export async function renderClip({
  clip,
  renderJobId,
  config = {},
  subtitles = [],
  outputDir = defaultOutputDir,
  tempDir = defaultTempDir,
  ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg',
  spawnFn = spawn,
  onProgress,
  makeDir = mkdir,
  write = writeFile,
  remove = unlink,
} = {}) {
  if (!clip?.raw_clip_path) throw new Error('raw_clip_path belum tersedia');

  const durationSec = seconds(Number(clip.end_sec) - Number(clip.start_sec));
  const cuts = parseCuts(config, durationSec);
  const totalSec = seconds(cuts.reduce((sum, c) => sum + (c.end - c.start), 0));
  const subtitleConfig = config.subtitle ?? {};
  const hookConfig = config.hook_banner ?? {};
  const hookText = hookConfig.enabled && hookConfig.text ? sanitizeAssText(hookConfig.text).toUpperCase() : null;
  const useSubtitles = subtitleConfig.enabled !== false && subtitles.length > 0;
  const dims = outputDimensions(config.aspect_ratio);

  await makeDir(outputDir, { recursive: true });
  await makeDir(tempDir, { recursive: true });

  const outputPath = resolve(outputDir, `clip-${clip.id}-render-${renderJobId}.mp4`);
  const assPath = (useSubtitles || hookText) ? resolve(tempDir, `clip-${clip.id}-render-${renderJobId}.ass`) : null;

  if (assPath) {
    const position = config.subtitle_position ?? subtitleConfig.position ?? 'bottom';
    const safeGaming = normalizeGamingConfig(config.gaming);
    const layout = subtitleLayout(position, Boolean(hookText), dims.height, safeGaming.split_ratio, safeGaming.facecam_position);
    const offsetSec = clamp(Number(config.subtitle_offset_sec ?? subtitleConfig.offset_sec ?? 0) || 0, -2, 2);
    const rawFontSize = resolveOverlaySize(config.subtitle_font_size ?? subtitleConfig.font_size, { kind: 'subtitle', fallback: 64 });
    const rawHookFontSize = resolveOverlaySize(config.hook_font_size ?? hookConfig.font_size, { kind: 'hook', fallback: 56 });
    const subtitleMaxWidth = resolveOverlayWidth(config.subtitle_max_width ?? subtitleConfig.max_width, 0.86);
    const hookMaxWidth = resolveOverlayWidth(config.hook_max_width ?? hookConfig.max_width, 0.86);

    const activeSubtitles = (Array.isArray(config.edited_subtitles) && config.edited_subtitles.length > 0)
      ? config.edited_subtitles
      : (Array.isArray(config.subtitles) && config.subtitles.length > 0)
        ? config.subtitles
        : subtitles;

    const hookFontKey = config.hook_font || 'anton';
    const subtitleFontKey = config.subtitle_font || subtitleConfig.font_family || 'montserrat';
    const hookFontName = await getFontNameFromFile(hookFontKey, defaultFontsDir);
    const subtitleFontName = await getFontNameFromFile(subtitleFontKey, defaultFontsDir);

    // Kalibrasi ukuran font: sesuaikan dengan rasio (ascender - descender) / unitsPerEm font
    // agar visual cap-height libass 100% sama dengan CSS font-size di canvas virtual React.
    const subScaleFactor = getFontScaleFactor(subtitleFontKey);
    const hookScaleFactor = getFontScaleFactor(hookFontKey);

    const targetWidth = dims.width;
    const baseSubSize = (targetWidth / 1080) * rawFontSize;
    const assFontSize = Math.round(baseSubSize * subScaleFactor);

    const baseBannerSize = (targetWidth / 1080) * rawHookFontSize;
    const assBannerFontSize = Math.round(baseBannerSize * hookScaleFactor);

    const remappedSubtitles = useSubtitles ? remapSubtitlesToCuts(activeSubtitles, cuts) : [];
    const subtitleLimitSec = totalSec > 5.5 ? seconds(totalSec - 5.0) : totalSec;

    const { karaoke: subtitleKaraoke, highlightColor } = normalizeSubtitleStyle({
      ...subtitleConfig,
      ...config,
    });

    const fallbackSubPos = defaultSubtitlePos(position);
    const subtitlePos = config.subtitle_pos
      ? resolveOverlayPos(config.subtitle_pos, fallbackSubPos)
      : fallbackSubPos;
    const hookPos = resolveOverlayPos(config.hook_pos, defaultHookPos());

    const assContent = toAss(remappedSubtitles, {
      fontName: process.env.SUBTITLE_FONT || subtitleFontName,
      bannerFontName: hookFontName,
      fontSize: assFontSize,
      bannerFontSize: assBannerFontSize,
      alignment: layout.alignment,
      marginV: layout.marginV,
      offsetSec: config.subtitle_offset_sec ?? subtitleConfig.offset_sec ?? 0,
      bannerText: hookText,
      bannerDurationSec: totalSec,
      primaryColour: assColour(subtitleConfig.color),
      highlightColour: assColour(highlightColor),
      highlightKeywords: subtitleConfig.highlight_keywords ?? [],
      playResX: dims.width,
      playResY: dims.height,
      durationSec: subtitleLimitSec,
      subtitleKaraoke,
      subtitlePos,
      hookPos,
      subtitleMaxWidth,
      hookMaxWidth,
    });

    await write(assPath, assContent);
  }

  let bgmPath = resolveBgmPath(config.bgm_file ?? config.bgm?.file);
  if (bgmPath) {
    try {
      await access(bgmPath);
    } catch {
      bgmPath = null;
    }
  }

  const args = buildArgs({ rawClipPath: clip.raw_clip_path, outputPath, config, assPath, durationSec, bgmPath });

  try {
    await runFfmpeg(ffmpeg, args, { spawnFn, totalSec, onProgress });
  } finally {
    if (assPath) {
      try { await remove(assPath); } catch { /* temp boleh tertinggal */ }
    }
  }

  return {
    outputPath,
    outputUrl: relative(projectRoot, outputPath).split('\\').join('/'),
    durationSec: totalSec,
  };
}
