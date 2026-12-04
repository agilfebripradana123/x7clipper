import { sanitizeSocialCaption } from './captionSanitizer.js';

export class NineRouterError extends Error {
  constructor(msg, status) { super(msg); this.name = 'NineRouterError'; this.status = status; }
}

function durationRuleForPreset(durationPreset = 'auto') {
  if (durationPreset === 'auto') {
    return `ATURAN DURASI WAJIB (Durasi Murni Sesuai Konteks):
- Biarkan durasi mengalir alami mengikuti panjang topik/momennya (rentang wajar fleksibel 20–240 detik tergantung isi).
- Jika momen lucu/reaksi/tips singkat sudah utuh di 35–45 detik, biarkan selesai di situ tanpa dipaksa dipanjangkan.
- Jika cerita/argumen/gameplay butuh 1,5–3,5 menit agar setup, klimaks, dan reaksinya utuh, ambil penuh tanpa dipotong di tengah jalan.
- Tetap wajib mulai dari awal kalimat/setup yang jelas dan berhenti setelah poin/reaksi selesai sepenuhnya.`;
  }
  if (durationPreset === 'short') {
    return 'ATURAN DURASI WAJIB: WAJIB setiap klip berdurasi antara 25 hingga 65 detik; DILARANG mengembalikan klip di bawah 25 detik kecuali durasi total video lebih pendek.';
  }
  if (durationPreset === 'long') {
    return 'ATURAN DURASI WAJIB: WAJIB setiap klip berdurasi antara 120 hingga 260 detik (2–4 menit penuh); DILARANG mengembalikan klip di bawah 120 detik kecuali durasi total video lebih pendek.';
  }
  return 'ATURAN DURASI WAJIB: WAJIB setiap klip berdurasi antara 60 hingga 135 detik (1–2 menit penuh); DILARANG mengembalikan klip di bawah 60 detik kecuali durasi total video lebih pendek.';
}

const SYSTEM_PROMPT = `Kamu adalah AI analis konten video dan Auto-Editor profesional. Tugasmu mencari 1–4 momen cerita atau pembahasan paling menarik dari transkrip yang diberikan yang utuh dan tuntas sesuai konteks (dilarang memotong pembicaraan di tengah konteks demi mengejar batas durasi), sekaligus menyusun editorial plan visualnya.

ATURAN WAJIB:
1. Output HANYA JSON valid. Tidak boleh ada teks lain di luar JSON.
2. Gunakan HANYA segment ID yang ada di transkrip (format [S{id}|{detik}]). DILARANG KERAS mengarang ID di luar daftar.
3. AWAL KLIP WAJIB JELAS (Self-Contained Opening):
   - DILARANG memulai klip di tengah kalimat atau dari kata sambung tanpa konteks (seperti "dan", "tapi", "soalnya", "karena", "makanya", "terus", "lalu", "itu").
   - Pilih "start_segment_id" tepat setelah jeda bicara [PAUSE] atau pada awal kalimat tanya/pernyataan baru yang langsung bisa dipahami penonton baru tanpa menonton bagian video sebelumnya.
4. AKHIR KLIP WAJIB TUNTAS (Complete Closing):
   - DILARANG memotong saat pembicara masih menjelaskan, masih di tengah kalimat, atau diakhiri kata sambung gantung (seperti "dan", "tapi", "karena", "jadi", "kalau", "yang").
   - Perpanjang "end_segment_id" sampai poin, punchline, atau jawaban benar-benar selesai dan diikuti [PAUSE] atau perpindahan topik.
5. Jika chunk hanya berisi intro, iklan, atau obrolan datar tanpa momen menarik, kembalikan "clips": [].
6. Untuk setiap klip, buat editorial plan pada "auto_edit":
   - "hook_banner_text": Judul hook punchy maksimal 6 kata (KAPITAL SEMUA) untuk banner atas video.
   - "recommended_layout": "full_crop" (fokus 1 orang/reaksi tajam) atau "blur_bg" (jika konten lebar/grafik/banyak orang).
   - "highlight_keywords": array 3–8 kata kunci penting dari klip tersebut untuk di-highlight warna kontras.
7. "suggested_caption": Tulis gaya admin clipper TikTok/Reels Indonesia asli (bahasa tongkrongan: "malah", "ujungnya", "eh", "sampe", "beneran", "ga nyangka", "pede banget", "kocak", "parah", "gini amat").
   - DILARANG gaya berita formal ("X melakukan Y sehingga Z", "momen ketika...", "inilah reaksi...", "simak penjelasan...").
   - Gunakan panggilan akrab/singkat YouTuber jika relevan (misal "bang windah", "om deddy", "bang radit") atau langsung kalimat reaksinya.
   - Variasikan angle tiap klip (reaksi spontan/dry humor, sindiran halus/plot twist, pancingan komentar santai, atau kutipan nyelekit singkat).
   - Panjang: 1 kalimat sangat pendek (5–11 kata di luar hashtag), huruf kecil semua (lowercase), TANPA emoji/emoticon.
   - Baris kredit "sc: yt ..." ditambahkan otomatis oleh sistem, jadi JANGAN tulis "sc:" atau "source:" secara manual.
   - Akhiri 2–3 hashtag saja: #namachannel + 1–2 hashtag topik/game spesifik. DILARANG hashtag spam (#fyp #viral #clips #shorts #momenkocak #videohiburan).
   - Contoh KAKU (DILARANG): "deddy corbuzier merasa terkejut mendengar kisah pengusaha sukses dari nol #deddycorbuzier #podcast #inspirasi"
   - Contoh NATURAL (TIRU): "om deddy sampe melongo denger cerita mulai dari nol ini #deddycorbuzier #podcastindo"

FORMAT OUTPUT:
{
  "chunk_summary": "Ringkasan 1 kalimat topik chunk ini",
  "clips": [
    {
      "title": "Judul hook singkat max 60 karakter",
      "start_segment_id": "S...",
      "end_segment_id": "S...",
      "viral_score": 1-100,
      "hook_type": "contrarian | story | actionable_tip | emotional | debate",
      "reason": "Alasan singkat kenapa momen ini menarik dan utuh",
      "suggested_caption": "Caption Gen Z relate + pancingan komen #hashtag1 #hashtag2 #hashtag3",
      "auto_edit": {
        "hook_banner_text": "HOOK PUNCHY MAKSIMAL ENAM KATA",
        "recommended_layout": "full_crop | blur_bg",
        "highlight_keywords": ["KATA1", "KATA2"]
      }
    }
  ]
}`;

export function cleanJsonString(raw) {
  const fenceMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)```/);
  if (fenceMatch) return fenceMatch[1].trim();
  const braceMatch = raw.match(/(\{[\s\S]*\})/);
  if (braceMatch) return braceMatch[1].trim();
  return raw.trim();
}

/** Parse teks respons: handle jika server mengembalikan Server-Sent Events (SSE) data: {...} */
export function parseResponseText(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('data:')) {
    const data = JSON.parse(trimmed);
    return data.choices?.[0]?.message?.content ?? '';
  }

  // Akumulasi streaming SSE chunk
  let fullContent = '';
  for (const line of trimmed.split(/\r?\n/)) {
    const s = line.trim();
    if (!s.startsWith('data:')) continue;
    const payload = s.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const chunk = JSON.parse(payload);
      const delta = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? '';
      fullContent += delta;
    } catch { /* skip chunk malform */ }
  }
  return fullContent;
}

/**
 * Kirim satu chunk transkrip ke 9router dan terima daftar klip.
 * Retry 1x jika JSON invalid.
 */
export async function selectClipsFromChunk(formattedText, {
  baseUrl = process.env.NINEROUTER_BASE_URL,
  apiKey = process.env.NINEROUTER_API_KEY,
  model = process.env.NINEROUTER_MODEL,
  fetchFn = globalThis.fetch,
  maxRetries = 1,
  durationPreset = 'auto',
  channelName = '',
} = {}) {
  const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const body = {
    model,
    stream: false,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: `${SYSTEM_PROMPT}\n\n${durationRuleForPreset(durationPreset)}` },
      { role: 'user', content: `Analisis transkrip berikut dan temukan momen terbaik:\n\n${formattedText}` },
    ],
  };

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new NineRouterError(`9router HTTP ${response.status}: ${text}`, response.status);
    }

    // 9router kadang balas SSE walau stream:false, jadi jangan percaya content-type.
    const text = await response.text();
    let content;
    try {
      const data = JSON.parse(text);
      content = data.choices?.[0]?.message?.content ?? '';
    } catch {
      content = parseResponseText(text);
    }
    if (content.trim().startsWith('data:')) content = parseResponseText(content);
    const cleaned = cleanJsonString(content);

    try {
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.clips)) {
        parsed.clips = parsed.clips.map((clip) => (
          clip?.suggested_caption != null
            ? { ...clip, suggested_caption: sanitizeSocialCaption(clip.suggested_caption) }
            : clip
        ));
      }
      return parsed;
    } catch (err) {
      lastError = new NineRouterError(`JSON parse gagal (attempt ${attempt + 1}): ${err.message}`);
    }
  }

  throw lastError;
}

const SYSTEM_PROMPT_GAMING = `Kamu adalah AI Gaming Clipper & Editor viral. Tugasmu memilih sebanyak mungkin momen gaming yang benar-benar kuat, seru, dan tidak tumpang tindih dari seluruh jendela kandidat sinyal puncak (heatmap/audio peak/transcript burst) yang diberikan.

ATURAN WAJIB:
1. Output HANYA JSON valid. Pilih sebanyak mungkin momen yang benar-benar kuat, seru, dan tidak tumpang tindih.
2. Tangkap satu alur momen utuh (Full Arc): Setup Lengkap (20-60 detik sebelum klimaks), Klimaks & Eskalasi utuh, dan Reaksi & Penutup Tuntas (15-45 detik sesudah klimaks).
3. Durasi ideal: 60-150 detik (1-2,5 menit) untuk momen berbasis cerita/komedi/interaksi chat, dan lebih pendek hanya jika aksi tunggal tanpa dialog panjang. Dilarang memotong di tengah kalimat.
4. Jika transkrip kosong, pilih murni berdasarkan timestamp kandidat sinyal (start_sec..end_sec).
5. moment_type WAJIB salah satu: CLUTCH | RAGE | FUNNY | JUMPSCARE | EPIC.
6. suggested_caption: Tulis gaya admin clipper TikTok/Reels Indonesia asli (bahasa tongkrongan: "malah", "ujungnya", "eh", "sampe", "beneran", "ga nyangka", "pede banget", "kocak", "parah", "gini amat").
   - DILARANG gaya berita formal ("X melakukan Y sehingga Z", "momen ketika...", "inilah reaksi...", "simak penjelasan...").
   - Gunakan panggilan akrab/singkat YouTuber jika relevan (misal "bang windah", "om deddy", "bang radit") atau langsung kalimat reaksinya.
   - Variasikan angle tiap klip (reaksi spontan, plot twist, pancingan komentar santai, kutipan nyelekit).
   - Panjang: 1 kalimat sangat pendek (5–11 kata di luar hashtag), huruf kecil semua (lowercase), TANPA emoji/emoticon.
   - Akhiri 2–3 hashtag saja: #namachannel + 1–2 hashtag game/topik spesifik. DILARANG hashtag spam (#fyp #viral #clips #shorts #momenkocak #videohiburan).
   - Contoh KAKU (DILARANG): "windah basudara mengalami kejadian lucu saat membantah komentar penonton #windahbasudara #gtavicecity #momenkocak"
   - Contoh NATURAL (TIRU): "bang windah niatnya ngebantah malah kena skakmat google #windahbasudara #gtavicecity"

FORMAT OUTPUT:
{
  "clips": [
    {
      "moment_type": "CLUTCH | RAGE | FUNNY | JUMPSCARE | EPIC",
      "title": "Judul hook singkat max 60 karakter",
      "hook_text": "HOOK SINGKAT KAPITAL",
      "viral_score": 1-100,
      "suggested_caption": "Caption Gen Z + 3 hashtag spesifik konteks",
      "start_sec": 0,
      "end_sec": 75
    }
  ]
}`;

async function selectGamingMomentsBatch(candidates, {
  baseUrl = process.env.NINEROUTER_BASE_URL,
  apiKey = process.env.NINEROUTER_API_KEY,
  model = process.env.NINEROUTER_MODEL,
  fetchFn = globalThis.fetch,
  maxRetries = 1,
  durationPreset = 'auto',
} = {}) {
  const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const userContent = candidates.map((c, i) => `#${i + 1} peak=${c.peak_sec}s (${c.source}, score=${c.score}) window=${c.start_sec}..${c.end_sec}s\n${c.formattedTranscript || (c.transcript || []).map((s) => `[${s.start}-${s.end}] ${s.text}`).join(' ') || '(tanpa transkrip)'}`).join('\n\n');
  const body = {
    model,
    stream: false,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: `${SYSTEM_PROMPT_GAMING}\n\n${durationRuleForPreset(durationPreset)}` },
      { role: 'user', content: `Pilih momen gaming terbaik dari kandidat berikut:\n\n${userContent}` },
    ],
  };

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new NineRouterError(`9router HTTP ${response.status}: ${text}`, response.status);
    }
    const text = await response.text();
    let content;
    try { content = JSON.parse(text).choices?.[0]?.message?.content ?? ''; } catch { content = parseResponseText(text); }
    if (content.trim().startsWith('data:')) content = parseResponseText(content);
    try {
      const parsed = JSON.parse(cleanJsonString(content));
      if (Array.isArray(parsed?.clips)) {
        parsed.clips = parsed.clips.map((clip) => (
          clip?.suggested_caption != null
            ? { ...clip, suggested_caption: sanitizeSocialCaption(clip.suggested_caption) }
            : clip
        ));
      }
      return parsed;
    } catch (err) {
      lastError = new NineRouterError(`JSON parse gagal (attempt ${attempt + 1}): ${err.message}`);
    }
  }
  throw lastError;
}

export async function selectGamingMoments(candidates = [], opts = {}) {
  if (candidates.length <= 10) return selectGamingMomentsBatch(candidates, opts);
  const allClips = [];
  let succeeded = 0;
  let lastError;
  for (let i = 0; i < candidates.length; i += 8) {
    try {
      const res = await selectGamingMomentsBatch(candidates.slice(i, i + 8), opts);
      succeeded++;
      if (Array.isArray(res?.clips)) allClips.push(...res.clips);
    } catch (err) {
      lastError = err;
    }
  }
  if (succeeded === 0 && lastError) throw lastError;
  return { clips: allClips };
}
