import { z } from 'zod';
import { refineClipBoundaries, expandClipToMinDuration } from './boundaryRefiner.js';

export { refineClipBoundaries };

export const DURATION_PRESETS = {
  auto: { minSec: 15, maxSec: 240, isAuto: true, label: 'Otomatis sesuai konteks' },
  short: { minSec: 25, maxSec: 65, label: '25–65 detik' },
  medium: { minSec: 60, maxSec: 135, label: '60–135 detik (1–2 menit)' },
  long: { minSec: 120, maxSec: 260, label: '120–260 detik (2–4 menit)' },
};

export function getDurationPreset(preset) {
  return DURATION_PRESETS[preset] || DURATION_PRESETS.auto;
}

const autoEditSchema = z.object({
  hook_banner_text: z.string().max(100).optional(),
  recommended_layout: z.enum(['full_crop', 'blur_bg']).optional(),
  highlight_keywords: z.array(z.string()).optional(),
}).optional();

const clipSchema = z.object({
  title: z.string().min(1).max(60),
  start_segment_id: z.string().regex(/^S\d+$/),
  end_segment_id: z.string().regex(/^S\d+$/),
  viral_score: z.number().int().min(1).max(100),
  hook_type: z.enum(['contrarian', 'story', 'actionable_tip', 'emotional', 'debate']),
  reason: z.string().min(1),
  suggested_caption: z.string().min(1),
  auto_edit: autoEditSchema,
});

/** Validasi respons AI, jalankan boundary refiner, resolve Segment-ID, lalu tambah safety padding. */
export function validateClips(rawClips, segmentMap, videoDuration, { minSec = 15, maxSec = 240, isAuto = true } = {}) {
  if (!Array.isArray(rawClips)) return [];

  // Urutkan daftar segmen untuk boundary refiner
  const allSegments = Object.entries(segmentMap || {})
    .map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => a.start - b.start);

  const idToIndex = new Map(allSegments.map((s, idx) => [s.id, idx]));

  const valid = [];
  for (const raw of rawClips) {
    const parsed = clipSchema.safeParse(raw);
    if (!parsed.success) continue;

    const clip = parsed.data;
    let startSegment = segmentMap[clip.start_segment_id];
    let endSegment = segmentMap[clip.end_segment_id];
    if (!startSegment || !endSegment || endSegment.end <= startSegment.start) continue;

    // Haluskan batas awal & akhir jika info segmen lengkap
    if (allSegments.length > 0 && idToIndex.has(clip.start_segment_id) && idToIndex.has(clip.end_segment_id)) {
      const origStartIdx = idToIndex.get(clip.start_segment_id);
      const origEndIdx = idToIndex.get(clip.end_segment_id);

      let refined = refineClipBoundaries(allSegments, origStartIdx, origEndIdx);
      if (!isAuto && minSec > 3) {
        refined = expandClipToMinDuration(allSegments, refined.startIdx, refined.endIdx, minSec, videoDuration);
      }
      startSegment = allSegments[refined.startIdx];
      endSegment = allSegments[refined.endIdx];
      clip.start_segment_id = startSegment.id;
      clip.end_segment_id = endSegment.id;
    }

    const start_sec = Math.max(0, startSegment.start - 0.35);
    const end_sec = Math.min(videoDuration, endSegment.end + 0.5);
    const duration = end_sec - start_sec;
    const minValid = isAuto ? (videoDuration < 20 ? 3 : 15) : 3;
    if (end_sec <= start_sec || duration < minValid || (maxSec && duration > maxSec)) continue;

    valid.push({ ...clip, start_sec, end_sec });
  }
  return valid;
}

/** Hapus klip bertumpuk >50%; prioritaskan viral_score tertinggi. */
export function deduplicateClips(clips) {
  const selected = [];

  for (const clip of [...clips].sort((a, b) => b.viral_score - a.viral_score)) {
    const overlapsSelected = selected.some((kept) => {
      const overlap = Math.max(0, Math.min(clip.end_sec, kept.end_sec) - Math.max(clip.start_sec, kept.start_sec));
      const shorterDuration = Math.min(clip.end_sec - clip.start_sec, kept.end_sec - kept.start_sec);
      return overlap > shorterDuration * 0.5;
    });
    if (!overlapsSelected) selected.push(clip);
  }

  return selected.sort((a, b) => a.start_sec - b.start_sec);
}
