import { z } from 'zod';
import { cleanJsonString, parseResponseText } from '../ninerouter.js';

const framingSchema = z.object({ layout_mode: z.enum(['full_crop', 'blur_bg']).optional(), crop_x: z.number().min(0).max(1).optional(), framing_reason: z.string().optional() });
const gamingSchema = z.object({ has_facecam: z.boolean(), facecam_box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable(), gameplay_focus: z.object({ x: z.number(), y: z.number(), zoom: z.number() }), reason: z.string() });
const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));
function gamingResult(data) {
  const box = data.facecam_box && {
    x: clamp01(data.facecam_box.x), y: clamp01(data.facecam_box.y),
    w: Math.min(1, Math.max(0.08, Number(data.facecam_box.w) || 0.08)),
    h: Math.min(1, Math.max(0.08, Number(data.facecam_box.h) || 0.08)),
  };
  if (box) { box.w = Math.min(box.w, 1 - box.x); box.h = Math.min(box.h, 1 - box.y); }
  const focus = { x: clamp01(data.gameplay_focus.x), y: clamp01(data.gameplay_focus.y), zoom: Math.max(1, Number(data.gameplay_focus.zoom) || 1) };
  return { layout_mode: box && data.has_facecam ? 'gaming_split' : 'blur_bg', has_facecam: Boolean(data.has_facecam && box), facecam_box: box, gameplay_focus: focus, framing_reason: data.reason || 'Gaming framing fallback.' };
}

const VISION_SYSTEM_PROMPT = `Kamu adalah Video Framing Director. Untuk content gaming, deteksi facecam dan area gameplay dari frame 16:9. OUTPUT HANYA JSON VALID: { "has_facecam": boolean, "facecam_box": { "x": 0, "y": 0, "w": 0.2, "h": 0.2 } | null, "gameplay_focus": { "x": 0.5, "y": 0.5, "zoom": 1 }, "reason": "..." }. Semua koordinat rasio 0..1.`;

export async function determineFraming(framesBase64, clipTitle = '', { baseUrl = process.env.NINEROUTER_BASE_URL, apiKey = process.env.NINEROUTER_API_KEY, visionModel = process.env.NINEROUTER_VISION_MODEL || process.env.NINEROUTER_MODEL, fetchFn = globalThis.fetch, fallbackLayout = 'full_crop', fallbackCropX = 0.5, contentMode = 'standard' } = {}) {
  const fallback = (msg = null) => contentMode === 'gaming'
    ? { ...gamingResult({ has_facecam: false, facecam_box: null, gameplay_focus: { x: .5, y: .5, zoom: 1 }, reason: msg ? `Fallback Vision: ${msg}` : 'Gaming Vision tidak tersedia.' }), crop_x: .5 }
    : { layout_mode: fallbackLayout === 'blur_bg' ? 'blur_bg' : 'full_crop', crop_x: clamp01(fallbackCropX), framing_reason: msg ? `Fallback (Vision 9router gagal: ${msg})` : 'Fallback default.' };
  if (!Array.isArray(framesBase64) || !framesBase64.length || !baseUrl) return fallback();
  const payload = { model: visionModel, stream: false, temperature: .2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: VISION_SYSTEM_PROMPT }, { role: 'user', content: [{ type: 'text', text: `Analisis frame video ${contentMode === 'gaming' ? 'gaming 16:9' : ''}: "${clipTitle}".` }, ...framesBase64.map((url) => ({ type: 'image_url', image_url: { url } }))] }] };
  let error = null;
  for (let i = 0; i < 2; i++) try {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(payload) });
    if (!res.ok) { error = `HTTP ${res.status}`; continue; }
    const text = await res.text(); let content;
    try { content = JSON.parse(text).choices?.[0]?.message?.content || ''; } catch { content = parseResponseText(text); }
    const parsed = JSON.parse(cleanJsonString(content));
    if (contentMode === 'gaming') { const valid = gamingSchema.safeParse(parsed); if (valid.success) return gamingResult(valid.data); }
    else { const valid = framingSchema.safeParse(parsed); if (valid.success) return { layout_mode: valid.data.layout_mode || 'blur_bg', crop_x: clamp01(valid.data.crop_x ?? .5), framing_reason: valid.data.framing_reason || 'Vision framing.' }; }
    error = 'Format output AI tidak valid';
  } catch (e) { error = e.message; }
  return fallback(error);
}
