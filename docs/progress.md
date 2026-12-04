# Log Progres Proyek Web Clipper

Dokumentasi jejak eksekusi setiap fase sesuai spesifikasi `PRD.md` dan panduan `AGENTS.md`.

---

## [2026-11-20] Inisialisasi Struktur Direktori & Git Ignore (Fase 0 - Item 1)
- **Tujuan:** Menyiapkan struktur direktori dasar proyek dan konfigurasi `.gitignore`.
- **Direktori dibuat:**
  - `backend/` — API REST & Queue Dispatcher (Laravel/Node).
  - `worker/` — Worker processing (yt-dlp, subtitle parser, FFmpeg, 9router client).
  - `frontend/` — Web video editor UI (React + Vite + Tailwind).
  - `storage/tmp/` — File unduhan dan segment temporal.
  - `storage/transcripts/` — Cache subtitle/transkrip JSON.
  - `storage/raw-clips/` — Video clip potongan parsial.
  - `storage/exports/` — Hasil final render FFmpeg.
  - `docs/` — Dokumentasi progres per iterasi.
- **File ditambahkan:**
  - `.gitignore` (abaikan dependensi, environment file, dan isi storage sementara).
  - `.gitkeep` di setiap direktori kosong.
- **Status:** Selesai.

## [2026-11-20] Template Environment (Fase 0 - Item 2)
- **Tujuan:** Mendokumentasikan konfigurasi layanan dan binary eksternal tanpa menyimpan secret.
- **File ditambahkan:** `.env.example`.
- **Variabel:** 9router, Redis, MySQL, `yt-dlp`, FFmpeg, ffprobe, path storage, API port, dan konkurensi worker.
- **Status:** Selesai.

## [2026-11-20] Healthcheck Script (Fase 0 - Item 3)
- **Tujuan:** Script verifikasi kesiapan binary eksternal, Redis, dan 9router.
- **File ditambahkan:** `worker/scripts/healthcheck.js`, `worker/package.json` (deps: `ioredis`, `zod`).
- **Hasil uji:**
  - `yt-dlp` — FAIL (belum install di PATH)
  - `ffmpeg` — FAIL (belum install di PATH)
  - `ffprobe` — FAIL (belum install di PATH)
  - `Redis` — PASS (PONG ke `127.0.0.1:6379`)
  - `9router config` — FAIL (belum diset di `.env`)
- **Blocker:** Perlu install `yt-dlp` dan `ffmpeg` di PATH host sebelum Fase 1 uji riil.
- **Status:** Selesai (Fase 0 tuntas).

## [2026-11-20] Modul YouTube (Fase 1 - Item 1)
- **Tujuan:** Ambil metadata YouTube dan unduh subtitle VTT tanpa video penuh.
- **File ditambahkan:** `worker/src/youtube.js`, `worker/test/youtube.test.js`.
- **Kontrak:**
  - `getVideoMetadata(url)` validasi URL YouTube, panggil `yt-dlp --dump-json --no-playlist`, dan tolak video < 60 detik.
  - `downloadTranscript(url)` pilih subtitle manual `id`/`en`, fallback auto-caption, unduh VTT saja via `--skip-download`.
  - Error eksplisit: `InvalidUrlError`, `VideoTooShortError`, `TranscriptNotFoundError`, `YtDlpError`.
- **Hasil uji:** `node --test test/youtube.test.js` — PASS 6/6.
- **Status:** Selesai.

## [2026-11-20] Parser & Normalizer Transkrip (Fase 1 - Item 2)
- **Tujuan:** Parse format VTT/SRT, bersihkan tag HTML/rolling captions, dan gabungkan cue menjadi segmen kalimat 6–10 detik `[S{id}|{detik}]` dengan `segmentMap`.
- **File ditambahkan:** `worker/src/transcript.js`, `worker/test/transcript.test.js`.
- **Kontrak:**
  - `parseTimestamp(str)` konversi format `HH:MM:SS.mmm` / `MM:SS.mmm` / koma SRT ke float detik.
  - `parseTranscript(text)` hasilkan `{ segments, segmentMap, formattedText }`.
  - Durasi segmen dibatasi 6–10 detik dengan pemenggalan tanda baca kalimat (`.`, `!`, `?`).
- **Hasil uji:** `node --test` — PASS 10/10 (4 test baru transkrip + 6 test youtube).
- **Status:** Selesai.

## [2026-11-20] Chunker Transkrip Sliding Window (Fase 1 - Item 3)
- **Tujuan:** Pecah transkrip panjang ke segmen analisis AI terstruktur.
- **File ditambahkan:** `worker/src/chunker.js`, `worker/test/chunker.test.js`.
- **Kontrak:**
  - `chunkSegments(segments, durationSec)`
  - Durasi < 20 menit (1200 detik): 1 request utuh.
  - Durasi >= 20 menit: sliding window 15 menit (900 detik) dengan overlap 2 menit (120 detik).
  - Mengembalikan array chunk yang masing-masing membawa `formattedText` dan segmen terkait.
- **Hasil uji:** `node --test` — PASS 14/14 (4 test baru chunker).
- **Status:** Selesai.

## [2026-11-20] Client 9router (Fase 1 - Item 4)
- **Tujuan:** Kirim transkrip chunk ke endpoint OpenAI-compatible 9router untuk seleksi momen klip.
- **File ditambahkan:** `worker/src/ninerouter.js`, `worker/test/ninerouter.test.js`.
- **Kontrak:**
  - `selectClipsFromChunk(formattedText, options)` kirim ke `/v1/chat/completions`.
  - Request wajib memakai `temperature: 0.2` dan `response_format: { type: "json_object" }`.
  - System prompt mewajibkan 1–4 momen, hook/penutup kuat, dan Segment-ID grounding.
  - `cleanJsonString()` menghapus markdown code fence/preamble dan retry 1x jika `JSON.parse()` gagal.
- **Hasil uji:** `npm test` — PASS 18/18 (4 test baru 9router).
- **Status:** Selesai.

## [2026-11-20] Validator & Deduplikasi Klip (Fase 1 - Item 5)
- **Tujuan:** Validasi skema Zod pada respons AI, grounding Segment-ID ke float timestamp, penambahan padding pengaman, dan deduplikasi klip.
- **File ditambahkan:** `worker/src/validator.js`, `worker/test/validator.test.js`.
- **Kontrak:**
  - `validateClips(rawClips, segmentMap, videoDuration)` validasi skema via Zod, resolve Segment-ID, tolak durasi < 15s atau > 110s, hitung padding `-0.35s` dan `+0.50s` (clamped).
  - `deduplicateClips(clips)` deteksi overlap > 50% dari durasi klip terpendek, simpan hanya yang memiliki `viral_score` tertinggi.
- **Hasil uji:** `npm test` — PASS 26/26 (8 test baru validator).
- **Status:** Selesai.

## [2026-11-20] Smart Clipper (Fase 2 - Item 1)
- **Tujuan:** Unduh potongan video parsial menggunakan `yt-dlp --download-sections` tanpa download full video, lalu rapikan keyframe dan faststart via FFmpeg.
- **File ditambahkan:** `worker/src/clipper.js`, `worker/test/clipper.test.js`.
- **Kontrak:**
  - `clipSegment(url, startSec, endSec, options)`
  - Panggil `yt-dlp --download-sections "*start-end" --force-keyframes-at-cuts --ffmpeg-location ...`
  - Re-encode via `ffmpeg -c:v libx264 -preset veryfast -c:a aac -movflags +faststart`
  - Bersihkan file temp, kembalikan `{ clipPath, durationSec, sizeBytes }`.
- **Hasil uji:**
  - Unit test `node --test`: PASS 29/29.
  - Uji riil: potong detik `10s–25s` dari YouTube langsung menghasilkan file MP4 1080p h264 + aac 15.00s (5.02 MB) di `storage/raw-clips/live-test-01.mp4`.
- **Status:** Selesai.

## [2026-11-20] Subtitle Shift & Export (Fase 2 - Item 2)
- **Tujuan:** Iris subtitle ke rentang klip dan geser timestamp agar klip selalu mulai dari `00:00`.
- **File ditambahkan:** `worker/src/subtitleShift.js`, `worker/test/subtitleShift.test.js`.
- **Kontrak:**
  - `shiftSubtitles(segments, startSec, endSec)` filter irisan, clamp batas subtitle, lalu geser timestamp mundur sebesar `startSec`.
  - `toSrt(subtitles)` menghasilkan standar SRT.
  - `toAss(subtitles, style)` menghasilkan ASS dasar kompatibel filter subtitles FFmpeg.
- **Hasil uji:** `npm test` — PASS 33/33; mencakup clamp awal/akhir dan serialisasi SRT/ASS.
- **Status:** Selesai.

## [2026-11-20] Verifikasi Pemutaran Klip MP4 & Sinkronisasi Audio/Subtitle (Fase 2 - Item 3)
- **Tujuan:** Memastikan klip `.mp4` parsial hasil smart clipping dapat diputar mulus di browser tanpa freeze di 2 detik awal serta audio sinkron dengan teks subtitle.
- **Metrik & Hasil Verifikasi:**
  - File klip riil: `storage/raw-clips/podcast-clip-01.mp4` (durasi 37.65s, 9.62 MB).
  - Stream audio: start time `0.000000` (AAC).
  - Stream video: start time `0.040000` (1 frame pada 25fps, H.264), keyframe I-frame di frame awal.
  - Struktur MP4: moov atom di awal file (`-movflags +faststart`) untuk streaming instan di browser.
  - Decode FFmpeg 2 detik awal (`ffmpeg -xerror -ss 0 -t 2 -f null -`): 0 error, 0 desync, 0 frame corrupt.
  - Subtitle klip shifted: `storage/raw-clips/podcast-clip-01.srt` dan `.json` mulai tepat di `00:00,000` (7 baris dialog).
  - Unit test suite diperbarui: `npm test` — **PASS 34/34**.
- **Status:** Selesai (Fase 2 tuntas 100%).

## [2026-11-20] Database Schema, Model Eloquent & Relasi (Fase 3 - Item 1)
- **Tujuan:** Bootstrap Laravel 12 di `backend/`, koneksi MySQL `x7clip`, migrasi `projects`/`clips`/`render_jobs`, model Eloquent dengan casts serta relasi cascade.
- **Environment:** PHP 8.2.12 (XAMPP), Composer 2.6.6, MariaDB 10.4 XAMPP di `127.0.0.1:3307`, user `root` tanpa password, database `x7clip`.
- **File ditambahkan:**
  - `backend/` — skeleton Laravel 12 (`laravel/framework` v12.73.0) + `vendor/` + `composer.lock`.
  - `backend/database/migrations/2026_11_20_000001_create_projects_table.php`
  - `backend/database/migrations/2026_11_20_000002_create_clips_table.php`
  - `backend/database/migrations/2026_11_20_000003_create_render_jobs_table.php`
  - `backend/app/Models/Project.php`, `backend/app/Models/Clip.php`, `backend/app/Models/RenderJob.php`
  - `backend/tests/Feature/DatabaseConnectionTest.php`
  - `backend/tests/Feature/Models/ProjectModelTest.php`, `ClipModelTest.php`, `CascadeDeleteTest.php`
- **Keputusan:**
  - Koordinat klip `start_sec`/`end_sec` = `decimal(8,3)` dengan cast `float` di model.
  - Field JSON transkrip/subtitle/edit config = `longText` dengan cast `array`.
  - Foreign key `clips.project_id` dan `render_jobs.clip_id` memakai `cascadeOnDelete()`.
  - `phpunit.xml` dibiarkan tanpa override SQLite sehingga test memakai koneksi `.env` (`x7clip`).
- **Hasil uji:**
  - `php artisan migrate:fresh` — sukses, 6 migrasi (termasuk 3 tabel default Laravel).
  - `php artisan test` — **PASS 6/6 tests, 20 assertions** (termasuk cascade delete project -> clips -> render_jobs).
- **Status:** Selesai (Fase 3 Item 1 tuntas).

## [2026-11-20] Endpoint POST /api/projects & Redis Job Push (Fase 3 - Item 2)
- **Tujuan:** Terima URL YouTube, simpan project `queued`, lalu push job analisis ke list Redis mentah `x7:jobs` untuk dikonsumsi worker.
- **File ditambahkan/diubah:**
  - `backend/app/Support/JobQueue.php` — helper statis `push(string $type, array $data)` via `Redis::connection()->lpush('x7:jobs', json_encode(...))`.
  - `backend/app/Http/Requests/StoreProjectRequest.php` — `youtube_url` required|string|max:512 + regex YouTube (watch, youtu.be, live, shorts).
  - `backend/app/Http/Controllers/Api/ProjectController.php` — create project, push job, 201 `{"data":{...}}`; push gagal -> `status=failed` + 503.
  - `backend/routes/api.php`, `backend/bootstrap/app.php` — registrasi route API tanpa Sanctum/`install:api`.
  - `backend/tests/Feature/Api/ProjectApiTest.php` — 3 feature test (invalid 422 tanpa job, watch URL 201 + job, youtu.be & /live/ diterima).
  - `backend/.env`, `backend/.env.example` — `REDIS_CLIENT=predis` (`predis/predis` v3.7.1, tanpa ekstensi phpredis).
- **Kontrak job Redis (`x7:jobs`):** `{"type":"analyze_project","project_id":<id>,"attempt":1}`.
- **Hasil uji:**
  - `php artisan test` — **PASS 9/9 tests, 35 assertions** (6 test lama + 3 test API).
  - `php artisan route:list --path=api` — `POST api/projects` -> `Api\ProjectController@store` (1 route).
- **Status:** Selesai (Fase 3 Item 2 tuntas).

## [2026-11-20] Endpoint GET /api/projects/{id} (Fase 3 - Item 3)
- **Tujuan:** Kembalikan status pipeline project + daftar klip rekomendasi untuk polling frontend.
- **File diubah:**
  - `backend/app/Http/Controllers/Api/ProjectController.php` — `show()` eager-load `clips` urut `viral_score` DESC.
  - `backend/routes/api.php` — `GET /api/projects/{project}`.
  - `backend/tests/Feature/Api/ProjectShowApiTest.php` — 404 project tak dikenal + 200 dengan urutan skor & presisi desimal.
- **Respons:** `{"data":{id, youtube_url, video_title, duration_sec, status, error_message, created_at, clips:[{id,title,start_sec,end_sec,viral_score,hook_type,ai_reason,suggested_caption,raw_clip_path}]}}`.
- **Hasil uji:** `php artisan test` — **PASS 11/11 tests, 46 assertions**.
- **Status:** Selesai (Fase 3 Item 3 tuntas).

## [2026-11-20] Consumer Redis Worker (Fase 3 - Item 7)
- **Tujuan:** Worker Node mendengarkan list Redis `x7:jobs`, menjalankan pipeline analisis, dan menulis hasil ke DB.
- **File ditambahkan/diubah:**
  - `worker/src/consumer.js` — `BRPOP x7:jobs` (literal, tanpa prefix), dispatch `analyze_project`, retry maks 3 attempt (`attempt` +1 di-requeue), status `extracting` -> `analyzing` -> `ready`/`failed`.
  - `worker/src/db.js` — satu-satunya modul MySQL (`mysql2/promise`): `markExtracting`, `saveTranscript`, `markAnalyzing`, `markQueued`, `failProject`, `saveClipsAndReady`.
  - `worker/src/env.js` — loader `.env` sederhana untuk runtime worker.
  - `worker/test/consumer.test.js` — 6 test (happy path, project hilang, requeue, failed, tipe job tak dikenal, serialisasi params DB).
  - `worker/package.json` — dependency `mysql2` + script `npm run consumer`.
- **Guardrail yang diterapkan:**
  - Query MySQL terisolasi di `worker/src/db.js` (mudah diganti HTTP callback).
  - `REDIS_PREFIX=` kosong di `backend/.env{,.example}`; diverifikasi `redis-cli keys *jobs*` hanya `x7:jobs`.
  - Test backend memakai database terpisah `x7clip_test` lewat `phpunit.xml`.
  - Insert `clips` + update `projects.status='ready'` dalam satu transaksi; `created_at`/`updated_at` diisi `NOW()`; kolom JSON diserialisasi `JSON.stringify()`.
- **Hasil uji:** `npm test` — **PASS 40/40** (34 test lama + 6 test consumer).
- **Status:** Selesai (Fase 3 Item 7 tuntas).

## [2026-11-21] Endpoint Simpan Konfigurasi Editor (Fase 3 - Item 5)
- **Tujuan:** Menyimpan state editor (trim, rasio, crop, style subtitle) dan revisi subtitle sebelum render final.
- **File ditambahkan/diubah:**
  - `backend/app/Http/Controllers/Api/ClipController.php` — `updateConfig()`: partial merge `edit_config_json`, replace `subtitle_json`.
  - `backend/routes/api.php` — `PATCH /api/clips/{clip}/config`.
  - `backend/app/Http/Controllers/Api/ProjectController.php` — `show()` mengekspos `subtitle_json` + `edit_config_json` per klip.
  - `backend/tests/Feature/Api/ClipConfigApiTest.php` — 7 test (404, simpan+replace, partial patch, validasi rasio/crop, trim di luar durasi, subtitle terbalik, GET project state).
- **Validasi:**
  - `aspect_ratio` ∈ `16:9|9:16`; `crop_x` 0..1; `font_size` 8..200; `subtitle.position` ∈ `top|middle|bottom`.
  - `trim_end > trim_start` dan rentang trim ≤ durasi klip (`end_sec - start_sec`).
  - Tiap subtitle `end > start`; teks maks 500 karakter; maks 2000 baris.
- **Hasil uji:** `php artisan test` — **PASS 25/25 (98 assertions)**.
- **Status:** Selesai (Fase 3 Item 5 tuntas).

## [2026-11-21] Antrean Render Final & Polling Progres (Fase 3 - Item 6)
- **Tujuan:** Endpoint antre render final dari state editor + endpoint polling progres untuk UI.
- **File ditambahkan/diubah:**
  - `backend/app/Http/Controllers/Api/RenderJobController.php` — `store()` + `show()`.
  - `backend/routes/api.php` — `POST /api/clips/{clip}/render`, `GET /api/render-jobs/{renderJob}`.
  - `backend/tests/Feature/Api/ClipRenderApiTest.php` — 6 test (409 klip belum siap, create+push, reuse job aktif, enqueue gagal 503, show progres/output, 404).
- **Kontrak:**
  - Klip belum `ready` / file mentah hilang → 409 tanpa membuat job.
  - Sukses → `render_jobs` baru (`queued`, `progress_percent=0`) + push `render_clip` → 202.
  - Job `queued|rendering` aktif dipakai ulang → 202 tanpa push (anti double-render).
  - Gagal enqueue Redis → job `failed` + 503.
- **Hasil uji:** `php artisan test` — **PASS 31/31 (128 assertions)**.
- **Status:** Selesai (Fase 3 tuntas). Handler `render_clip` + `renderer.js` menyusul di Fase 5 Item 1.

## [2026-11-21] Final Render Engine & Handler Render (Fase 5 - Item 1)
- **Tujuan:** Render final FFmpeg (trim → crop/scale → burn-in subtitle) plus update progres ke `render_jobs`.
- **File ditambahkan/diubah:**
  - `worker/src/renderer.js` — `buildArgs`, `buildFilters`, `parseProgressPercent`, `trimRange`, `renderClip` (spawn FFmpeg).
  - `worker/src/subtitleShift.js` — `toAss` menerima `playResX/Y`, `alignment`, `primaryColour`; helper `assColour('#RRGGBB')`.
  - `worker/src/db.js` — `getRenderJob`, `markRenderStarted`, `updateRenderProgress`, `markRenderDone`, `markRenderFailed`; `getClip` kini membawa `subtitle_json`/`edit_config_json`.
  - `worker/src/consumer.js` — `renderClipJob` + dispatch `render_clip` (progres di-throttle 5%, gagal tidak crash).
  - `worker/test/{renderer,consumer}.test.js` — test murni renderer + handler render.
  - `.env.example` — `SUBTITLE_FONT=Arial`.
- **Kontrak render:**
  - Output `storage/exports/clip-<clipId>-render-<jobId>.mp4`, `output_url` relatif terhadap root proyek.
  - 16:9 → `scale=1920:1080` + letterbox; 9:16 → crop lebar `ih*9/16` posisi `crop_x` (0..1) lalu `scale=1080:1920`.
  - ASS sementara di `storage/tmp/` memakai PlayRes sama dengan output, dihapus setelah render.
- **Hasil uji:** `npm test` — **PASS 57/57**. Smoke riil `clip-11.mp4`: FFmpeg exit 0, `ffprobe` 1080x1920, 4.004s, subtitle burn-in tanpa error filter.
- **Status:** Selesai (Fase 5 Item 1 tuntas). User harus restart consumer agar handler `render_clip` aktif.

## [2026-11-21] Scaffold Frontend & Status Tracker (Fase 4 - Item 1)
- **Tujuan:** Aplikasi React untuk input URL YouTube dan memantau pipeline sampai `ready`/`failed`.
- **File ditambahkan/diubah:**
  - `frontend/package.json` — React 19, Vite 6, Tailwind v4 (`@tailwindcss/vite`), font display/sans/mono.
  - `frontend/vite.config.js` — plugin react + tailwind, proxy `/api` → `http://127.0.0.1:8000`.
  - `frontend/src/api.js` — `createProject`, `getProject`, plus stub `patchClipConfig`, `prepareClip`, `renderClip`, `getRenderJob`; error membawa `err.status` dan `err.body`.
  - `frontend/src/App.jsx` — form URL + validasi 422 server, panel pipeline, polling 2 dtk (berhenti di `ready`/`failed`), ringkasan `N klip siap`, reset.
  - `frontend/src/components/StatusTracker.jsx` — stepper 4 tahap (antrean/ekstraksi/analisis/siap), state done/active/failed.
  - `frontend/src/index.css` — token `@theme` (void/panel/ink/accent/ok/fail), animasi rise/stage-pulse, `prefers-reduced-motion`.
- **Aksesibilitas:** label input, `aria-live` status, `role="alert"` error, focus-visible, submit via Enter.
- **Hasil uji:** `npm run build` — **PASS** (31 modules, CSS 21.31 kB, JS 235.95 kB).
- **Status:** Selesai (Fase 4 Item 1 tuntas). Placeholder "Lihat rekomendasi klip" diganti di Item 2.

## [2026-11-21] Daftar Rekomendasi Klip (Fase 4 - Item 2)
- **Tujuan:** Menampilkan klip hasil AI dengan skor, hook, durasi, alasan, dan aksi persiapan klip.
- **File ditambahkan/diubah:**
  - `frontend/src/components/ClipList.jsx` — grid kartu klip, badge skor viral, chip hook (ID), durasi `m:ss`, alasan AI, caption; aksi "Edit Klip"/"Coba lagi" → `prepareClip`; badge state `idle|preparing|ready|failed`; empty state.
  - `frontend/src/App.jsx` — `shouldKeepPolling` (lanjut polling saat `ready` tapi masih ada klip `preparing`), render `<ClipList>` di bawah tracker.
- **Perilaku:**
  - Klik "Edit Klip" → POST prepare, lalu refresh project; poll 2 dtk berhenti saat tidak ada klip `preparing`.
  - Error prepare (409/503/jaringan) tampil per kartu (`role="alert"`), daftar tetap utuh.
  - `ready` → tombol "Buka editor" placeholder (item 3).
- **Hasil uji:** `npm run build` — **PASS** (32 modules, CSS 23.50 kB, JS 241.23 kB).
- **Status:** Selesai (Fase 4 Item 2 tuntas).

## [2026-11-21] Web Editor: Player + Trim Slider (Fase 4 - Item 3)
- **Tujuan:** Editor klip dengan pemutar video dan pemilihan rentang trim.
- **File ditambahkan/diubah:**
  - `frontend/src/components/Editor.jsx` — player `<video src="/api/clips/{id}/video">`, transport play/pause, timeline scrubber + dua handle trim, tombol simpan/reset.
  - `frontend/src/components/ClipList.jsx` — tombol "Buka editor" aktif saat `prepare_status=ready`, prop `onOpenEditor`.
  - `frontend/src/App.jsx` — state `editingClipId`, render `Editor` vs list, polling pause saat editor aktif.
- **Kontrak:**
  - Durasi clip = `end_sec - start_sec`; `trim_start/trim_end` relatif `00:00` klip, minimum gap 1 dtk.
  - Handle trim: pointer capture (mouse/touch) + keyboard Arrow 0.1 dtk / Shift 1 dtk / Home/End, `role="slider"` + `aria-value*`.
  - Playback loop kembali ke `trim_start` saat melewati `trim_end`; play di luar rentang otomatis seek.
  - Simpan: `PATCH /api/clips/{id}/config` body `{ edit_config: { trim_start, trim_end } }` (partial merge, kunci lain tetap).
  - Video error → overlay + muat ulang; error simpan tampil inline.
- **Hasil uji:** `npm run build` — **PASS** (33 modules, CSS 27.77 kB, JS 252.31 kB).
- **Status:** Selesai (Fase 4 Item 3 tuntas).

## [2026-11-21] Rasio Aspek & Overlay Crop (Fase 4 - Item 4)
- **Tujuan:** Mode `16:9` / `9:16` dengan pemilihan area crop vertikal yang konsisten dengan render final.
- **File diubah:**
  - `frontend/src/components/Editor.jsx` — state `aspectRatio` + `cropX`, geometri stage via `ResizeObserver` + `videoWidth/Height`, overlay crop 9:16 draggable, simpan gabungan trim + rasio + crop.
- **Kontrak:**
  - `crop_x = left / (displayW - frameW)`, rentang 0..1 — sama dengan perhitungan renderer (`crop_x * (iw - ih*9/16)`).
  - Overlay 9:16: border + dim/hatch di luar area, pointer capture mouse/touch, keyboard Arrow ±1% / Shift ±10% / Home/End, `role="slider"`.
  - Mode 16:9 menyembunyikan overlay dan memakai frame penuh.
  - Satu PATCH `edit_config` berisi `trim_start`, `trim_end`, `aspect_ratio`, `crop_x` (partial merge).
  - Reset crop ke tengah (0.5) tersedia.
- **Hasil uji:** `npm run build` — **PASS** (33 modules, CSS 28.67 kB, JS 257.26 kB).
- **Status:** Selesai (Fase 4 Item 4 tuntas).

## [2026-11-21] Panel Subtitle & Caption Live (Fase 4 - Item 5)
- **Tujuan:** Mengedit subtitle bertimestamp dan melihat hasilnya langsung di player sebelum render.
- **File diubah/ditambah:**
  - `frontend/src/components/Editor.jsx` — state `subtitle` (enabled/position/font_size/color) + daftar baris (start/end string, text), overlay caption live, validasi baris, simpan gabungan.
  - `backend/app/Http/Controllers/Api/RenderJobController.php` — `download()` (`response()->file`, `Content-Disposition: attachment`).
  - `backend/routes/api.php` — `GET /api/render-jobs/{renderJob}/download`.
  - `backend/tests/Feature/Api/ClipRenderApiTest.php` — test unduh file done + 404 saat belum done/file hilang.
- **Kontrak:**
  - Baris subtitle: `start>=0`, `end>start`, `end<=durasi+0.5`, teks non-kosong maks 500; diurutkan per `start` saat simpan.
  - Simpan satu PATCH: `edit_config.subtitle` + `subtitles` (replace penuh), bersama trim/rasio/crop.
  - Overlay: `fontPx = font_size * (displayedHeight / outputHeight)`, `outputHeight` 1920 (9:16) / 1080 (16:9), font `Arial`, dipotong ke area crop 9:16.
  - Download hanya untuk job `done` dengan file ada; selain itu 404.
- **Hasil uji:** `npm run build` PASS (33 modules); `php artisan test` PASS 33/33.
- **Status:** Selesai (Fase 4 Item 5 tuntas).

## [2026-11-21] Render Final & Unduh dari Editor (Fase 4 - Item 6)
- **Tujuan:** Menghubungkan tombol Render final ke antrean worker, menampilkan progres, dan mengunduh `.mp4`.
- **File diubah:** `frontend/src/components/Editor.jsx` — section "Ekspor", state render, polling, link unduh.
- **Perilaku:**
  - Render hanya aktif setelah config tersimpan; jika ada perubahan, tampil "Simpan dulu".
  - `POST /api/clips/{id}/render` → simpan job (queued) → poll `GET /api/render-jobs/{id}` tiap 1.5 dtk sampai `done|failed`.
  - Progress bar `role="progressbar"` + status `queued/rendering/done/failed`; progres tidak pernah mundur.
  - Job aktif dipakai ulang (tidak dobel render); tombol nonaktif saat queued/rendering.
  - `done` → tautan unduh `/api/render-jobs/{id}/download` + "Render ulang"; `failed` → `error_message` + "Coba lagi".
  - Error polling berhenti (tidak spam) dengan tombol coba lagi; timer dibersihkan saat unmount/ganti klip.
- **Hasil uji:** `npm run build` PASS (33 modules); `php artisan test` PASS 33/33 (135 assertions).
- **Status:** Selesai (Fase 4 tuntas 6/6).

## [2026-11-21] Batas Konkurensi Worker Render (Fase 5 - Item 2)
- **Tujuan:** Mencegah CPU penuh saat beberapa klip dirender bersamaan.
- **File diubah:**
  - `worker/src/consumer.js` — `renderConcurrency()` (env `RENDER_CONCURRENCY`, default 1, clamp 1–2), `createLimiter()`, lane render terpisah dari job analisis/prepare, `inFlight` tracking + shutdown menunggu render aktif.
  - `worker/test/consumer.test.js` — 3 test (clamp env, batas paralel + urutan, error tidak menghentikan antrean).
  - `.env.example` — `RENDER_CONCURRENCY=1` menggantikan `WORKER_CONCURRENCY`.
  - `docs/RUNNING.md` — catatan batas per proses consumer.
- **Perilaku:**
  - Job `render_clip` masuk limiter (maks 1–2 paralel); job lain tetap diproses di loop utama.
  - Shutdown (`Ctrl+C`) menunggu render aktif selesai sebelum menutup koneksi DB.
  - Batas berlaku per proses consumer; satu consumer per mesin.
- **Hasil uji:** `npm test` — **PASS 60/60**.
- **Status:** Selesai (Fase 5 Item 2 tuntas).

## [2026-11-21] Scheduled Cleanup File Sementara (Fase 5 - Item 3)
- **Tujuan:** Membersihkan file sementara di `storage/tmp/` dan potongan klip di `storage/raw-clips/` yang berusia lebih dari 24 jam agar disk tidak penuh.
- **File ditambahkan/diubah:**
  - `worker/scripts/cleanup.js` — script pembersih dengan opsi `--dry-run`, konfigurasi umur via `CLEANUP_MAX_AGE_HOURS` (default 24 jam).
  - `worker/test/cleanup.test.js` — 5 test (hapus file > 24 jam, perlindungan file baru dan `.gitkeep`, mode `--dry-run`, direktori tidak ada, toleransi error permission).
  - `worker/package.json` — penambahan script `npm run cleanup`.
  - `.env.example` — penambahan variabel `CLEANUP_MAX_AGE_HOURS=24`.
- **Guardrail:**
  - File `.gitkeep` tidak pernah dihapus.
  - Folder `storage/exports/` (hasil render final) dan `storage/transcripts/` tidak masuk target penghapusan.
- **Hasil uji:** `npm test` — **PASS 65/65**.
- **Status:** Selesai (Fase 5 Item 3 tuntas).

## [2026-11-21] Upload Video Lokal MP4 & Subtitle Fallback (Fase 5 - Item 4)
- **Tujuan:** Fallback cadangan jika IP server dibatasi atau diblokir oleh YouTube.
- **File ditambahkan/diubah:**
  - `backend/database/migrations/2026_11_21_040356_add_local_upload_fields_to_projects_table.php` — `youtube_url` dibuat nullable, penambahan kolom `source_type` ('youtube'|'upload') dan `local_video_path`.
  - `backend/app/Models/Project.php` — fillable `source_type`, `local_video_path`.
  - `backend/app/Http/Controllers/Api/ProjectController.php` — endpoint `upload()` menerima multipart `video` (mp4/mov/m4v max 500MB) dan `subtitle` (vtt/srt max 10MB), simpan ke `storage/uploads/`, enqueue job `analyze_project` dengan parameter upload.
  - `backend/tests/Feature/Api/ProjectUploadApiTest.php` — test validasi required dan alur upload berhasil + enqueue Redis.
  - `worker/src/clipper.js` — fungsi `clipLocalFile()`: pemotongan video parsial langsung dari file MP4 lokal via FFmpeg (tanpa `yt-dlp`).
  - `worker/src/db.js` — query project menyertakan `source_type`, `local_video_path`, `video_title`.
  - `worker/src/consumer.js` — dukungan `source_type === 'upload'` pada `analyzeProject` (baca subtitle langsung dari disk + ambil durasi via `ffprobe`) dan `prepareClip` (panggil `clipLocalFile`).
  - `frontend/src/api.js` — fungsi `uploadProject({ videoFile, subtitleFile })`.
  - `frontend/src/App.jsx` — tab selector (Tautan YouTube vs Unggah Video Lokal), form upload file MP4 dan subtitle VTT/SRT dengan progress spinner dan error feedback, handing over langsung ke status tracker.
- **Hasil uji:**
  - `php artisan test` — **PASS 35/35 (150 assertions)**.
  - `npm test` (worker) — **PASS 65/65**.
  - `npm run build` (frontend) — **PASS** (33 modules, CSS 32.10 kB / JS 279.13 kB).
- **Status:** Selesai (Fase 5 tuntas & seluruh MVP Fase 0 s/d 5 selesai!).

## [2026-11-21] Font Viral Terpisah, Caption Gen Z 9router & Stabilitas Preview/Auto-Save (Fase 8)
- **Tujuan:** 6 font viral open-source TTF, pembaca nama internal OpenType `name`, escaping Windows `fontsdir`, pemilih font terpisah untuk `hook_font` dan `subtitle_font`, AI caption generator Gen Z + 3 hashtag via 9router dengan fallback baca root `.env`, perbaikan auto-save `AbortController` + debounce 800ms + `withoutMiddleware('throttle')`, serta single-stream `<video>` + `<canvas>` blur background.
- **File diubah/ditambah:**
  - `storage/fonts/` & `frontend/public/fonts/` — bundle 6 font TTF (Montserrat-ExtraBold, Poppins-Black, Anton-Regular, BebasNeue-Regular, Oswald-Bold, PlusJakartaSans-ExtraBold).
  - `worker/src/fonts.js` — parser tabel OpenType `name` (`readTtfFontName`), map `VIRAL_FONTS`, dan resolver nama keluarga font `getFontNameFromFile`.
  - `worker/src/renderer.js` — render banner dengan `hook_font` dan subtitle dengan `subtitle_font`, normalisasi path Windows `fontsdir` (`D\:/...`).
  - `worker/src/subtitleShift.js` — `toAss()` menerima `bannerFontName` dan `fontName` terpisah untuk style banner dan default.
  - `worker/src/ninerouter.js` & `worker/src/validator.js` — system prompt menghasilkan `suggested_caption` gaya Gen Z Indonesia + 3 hashtag relevan.
  - `backend/config/services.php` & `backend/.env.example` — konfigurasi `services.ninerouter` dengan fallback otomatis membaca root `.env` (`base_path('../.env')`).
  - `backend/app/Http/Controllers/Api/ClipController.php` — validasi fleksibel `edit_config`, endpoint `generateCaption()` dengan `temperature: 0.85` tanpa template statis + respons `502` saat 9router gagal, dan pembersihan output buffer di `video()`.
  - `backend/routes/api.php` — `withoutMiddleware('throttle')` pada `PATCH /api/clips/{clip}/config` dan rute `POST /api/clips/{clip}/caption`.
  - `backend/tests/Feature/Api/ClipCaptionApiTest.php` — feature test dengan `Http::fake()` untuk verifikasi request transkrip ke 9router, penyimpanan `suggested_caption`, dan error `502` saat gagal.
  - `frontend/src/index.css` — pendaftaran `@font-face` untuk keenam font TTF.
  - `frontend/src/components/Editor.jsx` — single-stream `<video>` + `<canvas>` blur background, `isSeekingRef` guard untuk auto-skip, `AbortController` + debounce 800ms untuk auto-save dengan tombol `Coba Lagi`, pemilih font Hook Banner & Subtitle, serta panel Caption Medsos.
  - `frontend/src/api.js` — dukungan `options` (`signal`) pada `patchClipConfig()` dan method `regenerateCaption()`.
- **Hasil uji:**
  - `php artisan test` — **PASS 42/42 (191 assertions)**.
  - `npm test` (worker) — **PASS 87/87**.
  - `npm run build` (frontend) — **PASS** (33 modules, JS 290.61 kB).
- **Status:** Selesai (Fase 8 tuntas).

---

## [2026-11-23] Perbaikan Validasi 422 & Normalisasi Subtitle (Backend & Frontend)
- **Tujuan:** Menghilangkan error validasi 422 saat user mengosongkan teks baris subtitle atau saat cue awal video memiliki timestamp 0.0s (`end <= start`), serta memastikan pesan error spesifik per baris.
- **File diubah:**
  - `backend/app/Http/Controllers/Api/ClipController.php`:
    - Normalisasi awal `subtitles`: buang baris kosong (`trim($cue['text']) === ''`), cast `start` dan `end` ke float (`>= 0`), jika `start == 0 && end == 0` sesuaikan `end = 0.05s`, serta pertahankan `id` nullable.
    - Rule validasi `subtitles`: `'subtitles' => ['sometimes', 'array', 'max:2000']`, `'subtitles.*.id' => ['sometimes', 'nullable']`, `'subtitles.*.start' => ['required', 'numeric', 'min:0']`, `'subtitles.*.end' => ['required', 'numeric', 'gte:subtitles.*.start']`, `'subtitles.*.text' => ['nullable', 'string', 'max:500']`.
    - Pesan error spesifik per baris (`"Periksa baris subtitle #X: ..."`).
  - `backend/tests/Feature/Api/ClipConfigApiTest.php`:
    - Menambahkan feature test `test_subtitles_with_empty_text_is_cleaned_and_returns_200()` dan `test_subtitles_with_zero_start_and_zero_end_adjusted_and_returns_200()`.
    - Memperbarui test `test_rejects_reversed_subtitle_range()` dengan assertion pesan error baris spesifik.
  - `frontend/src/components/Editor.jsx`:
    - `validateRows`: mengabaikan teks kosong saat user mengedit sehingga tidak memicu error 422 di state lokal, validasi `e < s` (mengizinkan `e >= s`).
    - `handleSave`: normalisasi payload `{ id, start, end, text }` dengan clamping, penyesuaian otomatis `end` jika `<= start`, dan filter baris kosong sebelum dikirim ke server.
    - `handleRender`: auto-flush `handleSave()` jika state belum `saved` sebelum memicu render.
- **Hasil uji:**
  - `php artisan test` — **PASS 44/44 (204 assertions)**.
  - `npm test` (worker) — **PASS 87/87**.
  - `npm run build` (frontend) — **PASS** (33 modules, JS 290.81 kB).
- **Status:** Selesai.

---

## [2026-11-23] Live Preview 100% WYSIWYG & Virtual Resolution Canvas (Fase 8)
- **Tujuan:** Menyelaraskan seluruh preview di browser dengan output render FFmpeg 1:1, menghilangkan perbedaan ukuran font, posisi banner, outline, dan aspect ratio container.
- **File diubah:**
  - `backend/app/Http/Controllers/Api/ProjectController.php`:
    - Eager loading `latest_render_job` pada `show()` agar editor langsung mengetahui riwayat render klip tanpa klik ulang.
  - `worker/src/subtitleShift.js`:
    - `subtitleLayout`: menerima parameter `playResY` agar MarginV atas/bawah/tengah diskalakan proporsional terhadap resolusi frame (`1080x1920`, `1080x1080`, `1440x1080`, `1920x1080`).
    - `toAss`: menghitung `bannerMarginV` dan `bannerFontSize` secara proporsional sesuai rasio frame.
  - `frontend/src/components/Editor.jsx`:
    - Virtual Resolution Canvas: kontainer preview dirender pada resolusi target asli FFmpeg (`1080x1920`, `1080x1080`, `1440x1080`, `1920x1080`) dan diskalakan menggunakan `transform: scale(stageScale)`.
    - Parity Video Framing: mode `full_crop` dengan drag-to-pan dinormalisasi terhadap skala layar, mode `blur_bg` dengan single stream `<canvas>` (scale 1.15, blur 36px, brightness 0.85).
    - Parity Hook Banner & Subtitle: pemecah `splitViralSubtitlesPreview` 2-3 kata per baris, outline tebal multi-layer, highlight kata `#FFE600`, dan MarginV identik dengan `.ass`.
    - Toggle Preview: tombol "Live Preview Editan" vs "Hasil Render MP4" saat klip telah selesai dirender.
- **Hasil uji:**
  - `php artisan test` — **PASS 44/44 (204 assertions)**.
  - `npm test` (worker) — **PASS 87/87**.
  - `npm run build` (frontend) — **PASS** (33 modules, JS 293.84 kB).
- **Status:** Selesai.

---

## [2026-11-23] Redesign Studio Web Editor Layout & Dynamic Aspect Box (Fase 8)
- **Tujuan:** Merombak layout Studio Web Editor menjadi 3 zona bersih yang pas 1 layar desktop (`h-screen overflow-hidden`), menghitung dimensi bingkai video secara presisi `(boxW, boxH)` sesuai rasio aktif, perbaikan auto-render blur background canvas saat pause/seek/load, serta grid font 2-kolom dan collapsible auto-editor decision.
- **File diubah:**
  - `frontend/src/components/Editor.jsx`:
    - Layout 3-zona: Top Header Bar (`h-14`), Kolom Kiri (Studio Stage dengan radial dot grid + Timeline Multi-Cut `h-44`), Kolom Kanan (`w-[390px]` dengan 3 Tab rapi: Gaya & Hook, Subtitle, Export & Caption).
    - Dynamic Aspect Ratio Box: `boxW` dan `boxH` dihitung eksak terhadap luas stage yang tersedia (`availW`, `availH`), bingkai otomatis ramping untuk 9:16, kotak untuk 1:1, dan melebar untuk 4:3 & 16:9.
    - Blur Background Layer: canvas snapshot digambar langsung pada event `loadeddata`, `canplay`, `timeupdate`, dan `seeked` (termasuk saat video di-pause), dengan scale 1.18, blur 32px, brightness 0.75.
    - Grid Font 2-Kolom: nama font `Montserrat`, `Poppins`, `Anton`, `Bebas Neue`, `Oswald`, `Jakarta Sans` tampil penuh tanpa terpotong.
    - Auto-Editor Decision Banner: collapsible ringkas agar hemat ruang vertikal di panel pengaturan.
- **Hasil uji:**
  - `npm test` (worker) — **PASS 87/87**.
  - `npm run build` (frontend) — **PASS** (33 modules, JS 297.71 kB, CSS 45.09 kB).
- **Status:** Selesai.

---

## [2026-11-23] Kalibrasi Skala Font CSS vs libass & Header ASS Parity (Fase 8)
- **Tujuan:** Menyelaraskan ukuran visual font subtitle dan hook banner antara Live Preview browser dan hasil render FFmpeg (`libass`). `libass` menggunakan skala baris `ascender - descender` (bukan EM/cap-height seperti CSS), sehingga teks di FFmpeg sebelumnya tampak lebih kecil ~35-43% dibanding preview.
- **File diubah:**
  - `worker/src/fonts.js`:
    - Menambahkan rasio kalibrasi `scaleFactor` terukur dari tabel `head` dan `OS/2` / `hhea` untuk ke-6 font viral:
      - `montserrat`: 1.562 (`1562 / 1000`)
      - `poppins`: 1.762 (`1762 / 1000`)
      - `anton`: 1.7334 (`3550 / 2048`)
      - `bebas`: 1.300 (`1300 / 1000`)
      - `oswald`: 1.702 (`1702 / 1000`)
      - `jakarta`: 1.652 (`1652 / 1000`)
    - Menambahkan fungsi `getFontScaleFactor(fontKey)`.
  - `worker/src/subtitleShift.js`:
    - Header ASS `[Script Info]` sekarang menyertakan `ScaledBorderAndShadow: yes` dan `WrapStyle: 0`.
    - Parameter style diperbarui: `marginL: 40, marginR: 40`, `outline: 4`, `shadow: 2`.
    - `bannerFontSize` didukung langsung melalui argumen pemanggil.
  - `worker/src/renderer.js`:
    - `assFontSize` dikalikan dengan `subScaleFactor` (`getFontScaleFactor(subtitleFontKey)`).
    - `assBannerFontSize` dikalikan dengan `hookScaleFactor` (`getFontScaleFactor(hookFontKey)`).
  - `frontend/src/components/Editor.jsx`:
    - Menambahkan CSS `paintOrder: 'stroke fill'` pada teks subtitle dan hook banner agar stroke hitam digambar di luar huruf seperti `libass`.
    - Padding kiri/kanan teks `40px` (proporsional terhadap resolusi PlayResX), `lineHeight: 1.15`, `letterSpacing: '0px'`, `maxWidth: '100%'`, dan `wordBreak: 'break-word'` untuk kesamaan titik line wrapping.
  - `worker/test/renderer.test.js`:
    - Tes kalibrasi `Fontsize` untuk semua aspect ratio (`9:16`, `1:1`, `4:3`, `16:9`) dan validasi header ASS (`ScaledBorderAndShadow: yes`, `WrapStyle: 0`).
- **Hasil uji:**
  - `npm test` (worker) — **PASS 88/88**.
  - `npm run build` (frontend) — **PASS** (33 modules, JS 297.91 kB, CSS 45.04 kB).
- **Status:** Selesai.












## [2026-11-24] Natural Clip Boundaries: PAUSE Marker, Boundary Refiner, Silence Snapping (Fase 9)
- **Tujuan:** Hilangkan klip yang mulai kepotong di tengah kalimat dan berhenti mendadak saat pembicara belum selesai.
- **Lapis 1 - Penanda jeda & refiner batas:**
  - `worker/src/transcript.js`: `formattedText` kini menyisipkan `[PAUSE Xs]` di antara segmen bila `gap = next.start - prev.end >= 0.45` detik.
  - `worker/src/chunker.js`: `formatSegments` juga menyisipkan `[PAUSE Xs]` per chunk agar chunk window > 20 menit tetap punya penanda batas.
  - `worker/src/boundaryRefiner.js` (baru): `refineClipBoundaries(cues, startIdx, endIdx)`.
    - Guard pembuka: jika cue awal diawali kata sambung gantung (`dan, tapi, tetapi, soalnya, karena, makanya, terus, lalu, akhirnya, itu, gitu, padahal, sedangkan`) dan gap ke cue sebelumnya `< 0.5s`, mundur maks 3 cue sampai ketemu gap `>= 0.45s`.
    - Guard penutup: jika cue akhir diakhiri kata gantung (`dan, tapi, karena, jadi, terus, kalau, yang, atau, untuk, dengan, di, ke, nah, itu, seperti, kayak`) atau tanpa tanda baca akhir dan gap ke cue berikut `< 0.45s`, maju maks 6 cue / `+12s` sampai ketemu tanda baca akhir atau gap `>= 0.45s`.
  - `worker/src/validator.js`: `validateClips` memanggil `refineClipBoundaries` sebelum hitung `start_sec`/`end_sec`, lalu menulis balik `start_segment_id`/`end_segment_id` hasil refine.
- **Lapis 2 - Prompt editorial:**
  - `worker/src/ninerouter.js`: aturan 3 (Self-Contained Opening) dan aturan 4 (Complete Closing) ditambahkan; larangan mulai dari kata sambung / potong di tengah kalimat; wajib pilih start setelah `[PAUSE]`.
- **Lapis 3 - Silence snapping & safe tail padding:**
  - `worker/src/clipper.js`:
    - `parseSilencesFromStderr(stderr)` parse `silence_start` / `silence_end`.
    - `snapBoundariesToSilence(videoPath, targetStartOffset, targetEndOffset, { noiseThreshold: '-35dB', minDuration: 0.20 })`: start snap jendela `[-1.5s, +0.4s]` -> `silenceEnd - 0.15s`, fallback `-0.25s`; end snap jendela `[-0.2s, +2.5s]` -> `silenceStart + 0.35s`, fallback `+0.50s`.
    - `clipSegment` & `clipLocalFile` mengambil rentang bantalan (`padBefore = 2.0s`, `padAfter = 3.0s`, clamp ke durasi video), snap, lalu potong final dengan `-avoid_negative_ts make_zero -movflags +faststart`.
    - Return berubah menjadi `{ clipPath, actualStartSec, actualEndSec, durationSec, sizeBytes }` (sebelumnya hanya `durationSec`/`sizeBytes`). Opsi `enableSilenceSnap: false` mempertahankan jalur lama untuk test deterministik.
  - `worker/src/consumer.js`: `shiftSubtitles` dan `cuts` memakai `actualStartSec`/`actualEndSec`/`durationSec` hasil snap; `videoDuration: project.duration_sec` diteruskan ke clipper.
- **Tes baru:** `worker/test/boundaryRefiner.test.js` (4 kasus), tes `parseSilencesFromStderr` + `snapBoundariesToSilence` (snap & fallback) di `worker/test/clipper.test.js`, fixture `validator.test.js` diberi teks kalimat utuh agar tidak tersentuh refiner.
- **Hasil uji:**
  - `npm test` (worker) - **PASS 95/95**.
  - `php artisan test` (backend) - **PASS 44/44** (204 assertions).
  - `npm run build` (frontend) - **PASS** (33 modules, JS 297.91 kB, CSS 45.04 kB).
- **Status:** Selesai.


## [2026-12-01] UI Polish, Mobile Responsive, Fix Auto-Save 422 & Subtitle Akhir Render
- **Frontend UX:**
  - Riwayat proyek: pagination 10/halaman, search judul/URL, filter status, sort terbaru/terlama/judul, empty state + reset filter di `frontend/src/App.jsx`.
  - Guard `getProject(id)` menolak ID kosong (`frontend/src/api.js`), polling berhenti bila `project.id` invalid, Auto-Editor tidak polling bila `clip.project_id` kosong (`Editor.jsx`), dan `ProjectController::show` menyertakan `project_id` pada tiap clip.
  - Mobile responsive: layout editor jadi vertikal-scroll di bawah `lg`, header wrap, panel kanan full-width; filter riwayat grid 2 kolom; `html { overflow-x: hidden }` (`index.css`).
  - Adopsi `lucide-react` menggantikan SVG manual & emoji di `App.jsx`, `ClipList.jsx`, `StatusTracker.jsx`, `Editor.jsx`.
- **Fix auto-save gagal (422):**
  - Silence snapping memperpanjang klip mentah hingga `+5s`, sehingga validasi `trim_end`/`cuts` (`duration + 0.5s`) menolak payload auto-save.
  - Batas dinaikkan ke `duration + 6.0` di `backend/app/Http/Controllers/Api/ClipController.php` dan `validateRows` di `Editor.jsx`.
- **Fix subtitle menumpuk di akhir render:**
  - `toAss()` kini memakai `normalizeCueTimeline()` (apply offset -> buang `start >= durationSec` -> clamp `end <= durationSec` -> sort -> paksa non-overlap `prev.end <= next.start` -> dedup teks -> buang cue `< 0.05s`).
  - `renderClip()` me-remap `activeSubtitles` ke timeline `cuts` via `remapSubtitlesToCuts()` sebelum menulis ASS.
- **Hasil uji:**
  - `npm test` (worker) - **PASS 102/102**.
  - `php artisan test` (backend) - **PASS 44/44** (204 assertions).
  - `npm run build` (frontend) - **PASS**.
- **Status:** Selesai.

## [2026-12-01] Tahap 1 Fitur Gaming Clipper
- **Backend (`backend/`):**
  - Migrasi `2026_12_01_000001_add_gaming_fields_to_projects_and_clips.php`: tambah `projects.content_mode` (`regular|gaming`) dan `clips.moment_type` (nullable).
  - `ProjectController` (`store`, `upload`, `index`, `show`) menerima/mengembalikan `content_mode`, meneruskan ke payload Redis `analyze_project`, dan mengembalikan `moment_type` pada clip.
  - `ClipController@updateConfig`: mendukung `layout_mode: 'gaming_split'`, `subtitle_position: 'seam'`, serta objek `edit_config.gaming` (`split_ratio`, `facecam_position`, `facecam_box`, `gameplay_focus`, `divider_color`, `divider_height`).
- **Worker (`worker/`):**
  - `visionFramer.js` & `autoEditorAgent.js`: saat `content_mode === 'gaming'`, Vision model mendeteksi `facecam_box` 16:9 + `gameplay_focus`; jika ada facecam -> default `gaming_split` + `seam`; jika tidak ada/fallback -> `blur_bg`.
  - `renderer.js` & `subtitleShift.js`: `gaming_split` memecah input via `split=2`, crop facecam + gameplay focus, `vstack` dengan dimensi genap (`camH + gameH === targetHeight`), `drawbox` divider di garis sambungan, serta `subtitle_position: 'seam'` (`\an5`).
- **Frontend (`frontend/`):**
  - `App.jsx` & `api.js`: selector `Podcast / Regular` vs `Gaming (Facecam + Momen)` + badge `GAMING` di riwayat proyek.
  - `Editor.jsx`: opsi `Gaming Split` & `Garis Tengah (Seam)`, live preview 1-stream `<video>` ke `<canvas>` 1080x1920, mini-preview 16:9 interaktif drag/resize kotak facecam, 4 preset pojok, toggle posisi atas/bawah, slider porsi facecam & zoom gameplay.
- **Hasil uji:**
  - `php artisan test` (backend) - **PASS 49/49** (227 assertions).
  - `npm test` (worker) - **PASS 106/106**.
  - `npm run build` (frontend) - **PASS**.
- **Status:** Selesai.

## [2026-12-01] Tahap 2 Fitur Gaming Clipper (Multi-Signal Moment Discovery)
- **Worker (`worker/`):**
  - `worker/src/gamingSignals.js`:
    - `extractHeatmapPeaks(heatmap)`: local maxima `value >= 0.65`, dedup puncak `< 20s`, Top 12 `{ peak_sec, score, source: 'heatmap' }`.
    - `extractAudioPeaks(videoPathOrUrl)` & `parseAstatsPeaks(stderr)`: unduh audio ringan `yt-dlp -f worstaudio` ke `storage/tmp/project_{id}_audio.*` (dihapus di `finally`), analisis lonjakan dB per 1 detik via FFmpeg `astats` (Z-score), dedup `< 20s`, Top 12 `{ peak_sec, score, source: 'audio_peak' }`.
    - `buildGamingCandidateWindows(peaks, segments)`: bangun jendela `[peak_sec - 25s, peak_sec + 15s]` dengan atau tanpa transkrip.
  - `worker/src/ninerouter.js`: `selectGamingMoments()` dengan prompt khusus gaming (Setup pre-roll 8–15s -> Klimaks -> Reaksi post-roll 4–8s), hasilkan `moment_type` (`CLUTCH|RAGE|FUNNY|JUMPSCARE|EPIC`), `hook_text`, `viral_score`, `suggested_caption`, dan mode timestamp murni bila transkrip kosong.
  - `worker/src/youtube.js`, `worker/src/consumer.js`, `worker/src/db.js`: expose `heatmap`, jalankan pipeline gaming pada `content_mode === 'gaming'`, simpan `moment_type`, aman tanpa transkrip (`subtitle_json: []`).
  - `worker/test/gamingSignals.test.js`: 4 unit test baru (dedup heatmap, parsing FFmpeg `astats` peak, window dengan/tanpa transkrip, `selectGamingMoments`).
- **Frontend (`frontend/`):**
  - `frontend/src/components/ClipList.jsx`: badge berwarna `moment_type` (`CLUTCH`, `RAGE`, `FUNNY`, `JUMPSCARE`, `EPIC`) di kartu klip.
- **Hasil uji:**
  - `npm test` (worker) - **PASS 110/110**.
  - `php artisan test` (backend) - **PASS 49/49** (227 assertions).
  - `npm run build` (frontend) - **PASS**.
- **Status:** Selesai.

## [2026-12-01] Fix 422 Auto-Save `gaming_split`
- **Backend (`backend/app/Http/Controllers/Api/ClipController.php`):**
  - Normalisasi defensif `edit_config.gaming` sebelum validasi: isi default aman (`split_ratio: 0.35`, `facecam_position: 'top'`, `facecam_box: {x:0.02,y:0.65,w:0.22,h:0.30}`, `gameplay_focus: {x:0.5,y:0.5,zoom:1.15}`, `divider_color: '#FFE600'`, `divider_height: 4`).
  - Clamping + pembulatan 4 desimal agar float drift tidak memicu 422: `split_ratio` `[0.20, 0.50]`, `facecam_box` (`w/h` `[0.08, 1.0]`, `x` `[0, 1-w]`, `y` `[0, 1-h]`), `gameplay_focus` (`x/y` `[0, 1]`, `zoom` `[1.0, 2.5]`), `divider_height` int `[0, 12]`, `divider_color` hex `#RRGGBB`.
  - Feature test baru di `ClipConfigApiTest.php` (`gaming` parsial & overflow float + string numerik).
- **Frontend (`frontend/src/components/Editor.jsx`):**
  - Inisialisasi objek `gaming` lengkap saat user mengaktifkan `gaming_split` sebelum debounce auto-save.
  - Tambah `sanitizeGaming()` pada payload `patchClipConfig` dan selalu sertakan `gaming` tersanitasi.
  - Handler error 422 menampilkan pesan field pertama dari `err.body.errors` + `console.warn('[save] 422', err.body.errors)`.
- **Hasil uji:**
  - `php artisan test` (backend) - **PASS 51/51** (245 assertions).
  - `npm run build` (frontend) - **PASS** (2198 modules).
- **Status:** Selesai.

## [2026-12-01] Audit & Fix End-to-End `gaming_split`
- **Frontend (`frontend/src/components/Editor.jsx`):**
  - `<video>` diubah menjadi `z-0 opacity-0 pointer-events-none` (tidak `hidden`/`display: none`) di bawah `<canvas>` `z-10` agar Chrome tetap men-decode frame video.
  - `<canvas>` memakai `width={virtualDims.w}` & `height={virtualDims.h}`, `drawGamingSplit()` dengan guard `readyState >= 2 && videoWidth > 0`, cover crop `facecam_box`, crop `gameplay_focus` + zoom, urutan `top|bottom`, serta `fillRect` divider di seam.
  - Redraw otomatis saat `layout_mode`, `gaming`, `aspect_ratio`, event video (`loadeddata`, `canplay`, `seeked`, `timeupdate`), serta `requestAnimationFrame` saat `playing`.
  - Mini-preview 16:9 interaktif menampilkan frame video valid dengan drag/resize kotak facecam, double-click gameplay focus, 4 preset pojok, dan slider split/zoom.
- **Worker (`worker/src/renderer.js`, `worker/src/consumer.js`):**
  - Fix bug multi-cut: `buildMultiCutFilter()` kini melabeli video output `[outv]` dan `buildArgs()` memetakan `-map [outv]` + `-map [outa]`.
  - Tambah `normalizeGamingConfig()` di `renderer.js` untuk clamp nilai `gaming` malformed & fallback `divider_color` `#FFE600`.
  - `consumer.js`: `agentConfig` di-merge dengan `currentConfig` (nested merge `gaming`) agar konfigurasi user tidak hilang saat `prepare_clip`.
- **Hasil uji:**
  - `php artisan test` (backend) - **PASS 51/51** (245 assertions).
  - `npm test` (worker) - **PASS 114/114**.
  - `npm run build` (frontend) - **PASS** (2198 modules, JS 323.06 kB).
- **Status:** Selesai.

## [2026-12-01] Fleksibilitas Kamera Gaming (`facecam_focus`, `left/right` hstack, 4-Corner Resize & Lock Ratio)
- **Backend (`backend/app/Http/Controllers/Api/ClipController.php`):**
  - `facecam_position` mendukung `'top' | 'bottom' | 'left' | 'right'`.
  - `facecam_focus` (`{ x, y, zoom }`) dinormalisasi/clamp (`x, y` `[0, 1]`, `zoom` `[1.0, 2.5]`) + validasi.
- **Worker (`worker/src/renderer.js`, `worker/src/subtitleShift.js`):**
  - `left/right` memakai `hstack=inputs=2` dengan `camW`/`gameW` genap + `drawbox` divider vertikal.
  - `[vcam]` mendukung `facecam_focus` (`x, y, zoom`) crop sebelum scale.
  - `subtitleLayout('seam')` untuk `left/right` otomatis memakai alignment bawah yang aman.
- **Frontend (`frontend/src/components/Editor.jsx`):**
  - Kontrol posisi 4 arah (`Atas`, `Bawah`, `Kiri`, `Kanan`), slider Zoom Facecam (`1.0x–2.5x`), tombol Reset Fokus.
  - Mini-preview 16:9 dengan 4 handle resize sudut (`nw`, `ne`, `sw`, `se`) dan toggle `Kunci Rasio 16:9`.
  - Live canvas `drawGamingSplit()` mendukung `hstack` kiri/kanan + `facecam_focus` zoom/pan.
- **Hasil uji:**
  - `php artisan test` (backend) - **PASS 54/54** (260 assertions).
  - `npm test` (worker) - **PASS 116/116**.
  - `npm run build` (frontend) - **PASS** (4.05s).
- **Status:** Selesai.

## [2026-12-01] Ganti Rasio Aspek `4:3` menjadi `3:4`
- Backend, worker renderer, frontend editor, dan test sekarang memakai `3:4` dengan dimensi output `1080x1440`.
- Validasi API tidak lagi menerima `4:3`; pilihan editor dan crop FFmpeg memakai rasio portrait `3:4`.
- Hasil uji: backend 54/54 PASS, worker 116/116 PASS, frontend build PASS.

## [2026-12-01] Optimasi Pipeline Gaming Clipper untuk VOD Panjang (Maks. 5 Klip)
- **Worker (`worker/`):**
  - `worker/src/gamingSignals.js`:
    - Tambah `MAX_GAMING_CLIPS = 5` (override via `GAMING_MAX_CLIPS`) dan `MAX_GAMING_CANDIDATES = 7`.
    - Dynamic deduplication gap: `60s` untuk VOD `> 1800s` (30 menit), `20s` untuk video lebih pendek.
    - Tambah `extractTranscriptPeaks()` (Tier 2): deteksi jendela 15s dengan kepadatan reaksi/kata hype gaming dari VTT tanpa unduh audio.
    - Tambah `buildAudioSampleRanges()` & optimasi `extractAudioPeaks()` (Tier 3): `--concurrent-fragments 8`, ambil 4 blok 600s tersebar (`15%, 40%, 65%, 85%`) via `--download-sections` untuk VOD `> 2700s` (45 menit), serta FFmpeg `-vn -ac 1 -ar 8000`.
  - `worker/src/ninerouter.js`: `selectGamingMoments()` mengirim 1 request tunggal dan meminta 1–5 momen terbaik.
  - `worker/src/consumer.js`: fast-path 3 tingkat (Heatmap -> Transcript Burst `>= 3` -> Audio Sample) dan hard cap `.slice(0, MAX_GAMING_CLIPS)`.
  - `worker/test/gamingSignals.test.js`: unit test maks 7 kandidat, gap 60s, `extractTranscriptPeaks`, `buildAudioSampleRanges`, dan hard cap 5 klip.
- **Frontend (`frontend/src/App.jsx`):**
  - Tambah keterangan ringkas pada mode `Gaming (Facecam + Momen)` bahwa mode ini dioptimalkan untuk live replay panjang (cepat, maks. 5 momen terbaik).
- **Hasil uji:**
  - `npm test` (worker) - **PASS 120/120**.
  - `php artisan test` (backend) - **PASS 54/54** (260 assertions).
  - `npm run build` (frontend) - **PASS**.
- **Status:** Selesai.

## [2026-12-01] Audit & Perbaikan Windows Path Resolution di Worker
- **Root cause:** Penggunaan `new URL('../..', import.meta.url).pathname` di `worker/src/gamingSignals.js` menghasilkan `/D:/...` di Windows, sehingga `path.resolve(...)` menggandakan drive menjadi `D:\D:\...` (`ENOENT: mkdir`).
- **Perbaikan:**
  - `worker/src/gamingSignals.js` memakai `resolve(dirname(fileURLToPath(import.meta.url)), '../..')`; audit seluruh `worker/src/` memastikan tidak ada `.pathname` tersisa.
  - `worker/src/env.js` menyediakan konstanta terpusat (`ROOT_DIR`, `STORAGE_ROOT`, `STORAGE_TMP`, `STORAGE_RAW_CLIPS`, `STORAGE_EXPORTS`, `STORAGE_FONTS`) dan `resolveStoragePath()` yang membersihkan leading slash `/D:/` sebelum `isAbsolute`/`resolve`.
  - `worker/test/windowsPath.test.js`: unit test regresi memastikan bebas pola double-drive dan `mkdirSync(..., { recursive: true })` sukses.
- **Hasil uji:** `npm test` (`worker/`) — **PASS 122/122**.
- **Status:** Selesai.

## [2026-12-02] Gaming Full Arc (`-75s/+60s`), Hashtag Spesifik & Fix Badge Dobel
- **Worker (`worker/src/gamingSignals.js`, `ninerouter.js`, `consumer.js`):**
  - `buildGamingCandidateWindows()` diperlebar ke `[peak - 75s, peak + 60s]` (di-clamp ke `[0, durationSec]`), menggabungkan window yang tumpang tindih, dan menyertakan penanda jeda `[PAUSE Xs]` pada `formattedTranscript`.
  - `SYSTEM_PROMPT_GAMING` diubah ke alur **Full Arc** (Setup 20–60s -> Klimaks -> Reaksi/Penutup 15–45s, ideal 60–150s) dan mewajibkan 3 hashtag spesifik (dilarang `#gaming #clips #fyp` generik berulang).
  - `consumer.js` meneruskan `{ durationSec }` ke `buildGamingCandidateWindows` dan menjalankan `refineClipBoundaries()` pada klip gaming bila transkrip tersedia.
- **Frontend (`frontend/src/components/ClipList.jsx`):**
  - Menghilangkan duplikasi badge ketika `hook_type` sama dengan `moment_type`.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 122/122**.
  - `php artisan test` (`backend/`): **PASS 54/54** (260 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.

## [2026-12-02] Target Durasi Klip (`short | medium | long`), Window `[-120s, +150s]` & Auto-Expander
- **Backend (`backend/`):**
  - Migrasi `2026_12_02_000001_add_duration_preset_to_projects_table.php`: tambah kolom `projects.duration_preset` (`short|medium|long`, default `'medium'`).
  - `StoreProjectRequest` & `ProjectController` (`store`, `upload`, `index`, `show`) menerima, menyimpan, mengembalikan, dan meneruskan `duration_preset` ke payload Redis `analyze_project`.
- **Worker (`worker/`):**
  - `gamingSignals.js`: `buildGamingCandidateWindows` diperlebar menjadi `[peak - 120s, peak + 150s]`.
  - `ninerouter.js`: hapus bias durasi pendek 30s dan suntikkan aturan durasi wajib sesuai `duration_preset` pada `selectClipsFromChunk` dan `selectGamingMoments`.
  - `boundaryRefiner.js` & `validator.js`: tambah `DURATION_PRESETS`, `getDurationPreset`, `expandClipToMinDuration`, dan `expandTimestampRange` agar klip di bawah `minSec` diperluas otomatis ke batas jeda kalimat.
  - `consumer.js`: meneruskan `duration_preset` dan menjalankan auto-expander pada mode Regular maupun Gaming.
- **Frontend (`frontend/`):**
  - `api.js` & `App.jsx`: selector 3 tombol **Target Durasi Klip** (`Pendek 30-60 dtk`, `Sedang 1-2 mnt`, `Panjang 2-4 mnt`).
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 124/124**.
  - `php artisan test` (`backend/`): **PASS 57/57** (271 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.

## [2026-12-02] FacecamCropper 8-Handle, Modal Presisi, `facecam_fit` & Split Ratio `15%–70%`
- **Frontend (`frontend/src/components/FacecamCropper.jsx`, `Editor.jsx`):**
  - Komponen baru `FacecamCropper.jsx` dengan 8 handle resize (`nw`, `ne`, `sw`, `se`, `n`, `s`, `e`, `w`), drag pindah posisi, click & drag di area luar untuk menggambar kotak baru, overlay gelap + *rule-of-thirds*, serta dukungan `aspectLock` (`free`, `16:9`, `4:3`, `1:1`).
  - Tombol **Perbesar** di panel Gaming membuka modal presisi (`max-w-4xl`) lengkap dengan Play/Pause, scrub slider, dan tombol **Selesai**.
  - Tambah kontrol **Kunci Rasio Kotak**, **Mode Isi Panel Facecam** (`Penuh (Cover)` vs `Utuh (Contain)`), **Input Presisi (%)** (`X`, `Y`, `W`, `H` + `Reset Default`), dan perlebar slider `split_ratio` menjadi `15%–70%`.
  - Sinkronisasi `drawGamingSplit` pada `<canvas>` utama untuk mode `contain` (latar hitam centered) maupun `cover`.
- **Backend (`backend/app/Http/Controllers/Api/ClipController.php`):**
  - Perlebar normalisasi & validasi `split_ratio` ke `[0.15, 0.70]`, perlonggar minimum `facecam_box.w/h` ke `0.04`, dan dukung `facecam_fit` (`cover | contain`).
- **Worker (`worker/src/renderer.js`):**
  - `normalizeGamingConfig` dan `buildFilters` (`gaming_split`) mendukung `split_ratio` `0.15–0.70`, `facecam_box` `>= 0.04`, serta `facecam_fit: 'contain'` (`decrease` + `pad=...:black` + `setsar=1,format=yuv420p`) dan `'cover'`.
- **Hasil uji:**
  - `php artisan test` (`backend/`): **PASS 58/58** (284 assertions).
  - `npm test` (`worker/`): **PASS 125/125**.
  - `npm run build` (`frontend/`): **PASS** (`3.71s`).
- **Status:** Selesai.

## [2026-12-02] Fix `facecamAspectLock` Undeclared State di `Editor.jsx`
- Menambahkan deklarasi state `const [facecamAspectLock, setFacecamAspectLock] = useState('free')` di `frontend/src/components/Editor.jsx`.
- Hasil uji: `npm run build` (`frontend/`) — **PASS**.

## [2026-12-02] Fix `showFacecamModal` & Audit `no-undef` di `Editor.jsx` / `FacecamCropper.jsx`
- Menambahkan deklarasi state `const [showFacecamModal, setShowFacecamModal] = useState(false)` di `frontend/src/components/Editor.jsx`.
- Audit `eslint --rule "no-undef: error"` pada `Editor.jsx` dan `FacecamCropper.jsx`: **0 error**.
- Hasil uji: `npm run build` (`frontend/`) — **PASS**.

## [2026-12-02] Fix FFmpeg `EINVAL (-22)` pada Render `gaming_split` (`clip 262`)
- **Root cause:** Ekspresi filter `crop` di `worker/src/renderer.js` memakai fungsi `clamp(...)` yang tidak dikenal oleh `libavutil/eval` FFmpeg (`[Parsed_crop_6] Unknown function in 'clamp(...)'`), sehingga memicu `Invalid argument` / exit `-22` (`4294967274`).
- **Perbaikan:**
  - Mengganti `clamp(...)` menjadi `clip(...)` pada `camFocusCrop` dan `gameFilter` di `worker/src/renderer.js`.
  - Memperbaiki error reporting di `runFfmpeg()` (`stderrTail` 6000 char, memfilter baris penyebab asli seperti `[Parsed_`/`Unknown`/`Invalid`/`Error` alih-alih hanya mencetak `"Conversion failed!"`, plus log `ffmpeg args` dan `stderr`).
  - Uji render langsung terhadap `clip-262.mp4` dengan config DB asli selesai dengan **exit code 0**.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 125/125**.
  - `php artisan test` (`backend/`): **PASS 58/58** (284 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.

## [2026-12-02] Format Caption Sosial Lowercase & Tanpa Emoji/Emoticon
- **Worker (`worker/src/captionSanitizer.js`, `ninerouter.js`, `consumer.js`):**
  - Tambah `sanitizeSocialCaption()` untuk menghapus Unicode emoji/pictograph, ZWJ, variation selector, keycap, bendera regional, modifier warna kulit, serta emoticon teks (`:)`, `:D`, `xD`, `<3`, `T_T`, `^_^`, `:v`, dll.), lalu konversi ke `.toLowerCase()` dan rapikan spasi.
  - Perbarui `SYSTEM_PROMPT` (Regular) & `SYSTEM_PROMPT_GAMING` agar mewajibkan lowercase tanpa emoji/emoticon, dan sanitasi otomatis sebelum simpan ke DB.
- **Backend (`backend/app/Http/Controllers/Api/ClipController.php`):**
  - `generateCaption()` memperbarui prompt 9router + membersihkan emoji/emoticon, konversi `mb_strtolower`, dan rapikan spasi sebelum disimpan.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 128/128**.
  - `php artisan test` (`backend/`): **PASS 58/58** (284 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.

## [2026-12-02] Refactor Durasi Klip Otomatis Sesuai Konteks (`auto`)
- **Frontend (`frontend/src/App.jsx`, `api.js`):**
  - Menghapus 3 tombol pilihan manual `Target Durasi Klip` dan menggantinya dengan badge info `Durasi klip: Otomatis sesuai konteks pembicaraan & momen`.
  - Default `durationPreset` pada `createProject` & `uploadProject` diubah ke `'auto'`.
- **Backend (`backend/app/Http/Controllers/Api/ProjectController.php`, `StoreProjectRequest.php`):**
  - Default `duration_preset` diubah menjadi `'auto'` dengan validasi `in:auto,short,medium,long` (plus fallback `target_duration`).
- **Worker (`worker/src/validator.js`, `ninerouter.js`, `gamingSignals.js`, `consumer.js`):**
  - Tambah preset `'auto'` (`minSec: 15, maxSec: 240, isAuto: true`) sebagai default.
  - Mode `'auto'` di `ninerouter.js` membebaskan durasi mengikuti konteks topik/momen (20–240 detik) tanpa memaksa klip singkat melar ke 60 detik; `validator.js` & `consumer.js` melewati `expandClipToMinDuration` saat `isAuto`.
  - Jendela kandidat gaming di `gamingSignals.js` disesuaikan menjadi `[-90s, +90s]`.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 129/129**.
  - `php artisan test` (`backend/`): **PASS 58/58** (296 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.

## [2026-12-02] Caption Tone Admin Clipper: Natural, Singkat & Relevan
- `worker/src/ninerouter.js`: prompt Regular & Gaming kini meminta gaya admin clipper TikTok/Reels Indonesia asli, bahasa tongkrongan, panggilan YouTuber yang natural, variasi angle, 5–11 kata di luar hashtag, 2–3 hashtag spesifik, serta melarang gaya berita formal dan template spam.
- Sanitizer lowercase tanpa emoji/emoticon tetap diterapkan sebelum caption disimpan.
- Hasil uji: worker 129/129 PASS, backend 58/58 PASS (296 assertions), frontend build PASS.

## [2026-12-02] Samakan Kuantitas Rekomendasi Klip Gaming dengan Mode Regular (Hapus Cap 5 Klip)
- **Worker (`worker/src/gamingSignals.js`, `ninerouter.js`, `consumer.js`):**
  - Menghapus `MAX_GAMING_CLIPS = 5` dan `MAX_GAMING_CANDIDATES = 7`.
  - Tambah `getMaxGamingCandidates(durationSec)` (`<= 30m`: 12, `30-90m`: 18, `> 90m`: 25, atau env `GAMING_MAX_CANDIDATES`) serta sebaran 6 blok sampel audio (600s) untuk VOD > 45 menit.
  - `selectGamingMoments()` menghapus batas 5 klip dari prompt dan memproses per batch (8 kandidat/batch) jika kandidat > 10.
  - `consumer.js` menerapkan `deduplicateClips()` pada hasil gaming tanpa memotong ke 5 klip.
- **Frontend (`frontend/src/App.jsx`):**
  - Mengganti keterangan Mode Gaming agar mencerminkan jumlah rekomendasi fleksibel (tanpa menyebut maks. 5 klip).
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 130/130**.
  - `php artisan test` (`backend/`): **PASS 58/58** (296 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.

## [2026-12-02] Hapus Preset 1-Klik di Web Editor
- Menghapus panel `Hormozi`, `Podcast`, dan `Breaking` dari `frontend/src/components/Editor.jsx` agar konfigurasi editor diatur manual dan tidak tertimpa preset.
- Menghapus helper `applyPreset` yang sudah tidak dipakai.
- Hasil uji: `npm run build` (`frontend/`) — **PASS**.

## [2026-12-03] Fase Karaoke Subtitle + BGM Auto-Ducking
- **Worker (`worker/src/transcript.js`, `subtitleShift.js`, `renderer.js`):**
  - Parser VTT membaca tag word timestamp asli YouTube (`<HH:MM:SS.mmm><c>`) ke field opsional `words` tanpa mengarang timing jika tidak tersedia.
  - `toAss()` mendukung `karaoke: true` (highlight kata per kata `\k` bila `words` valid, fallback per-cue bila `words` kosong).
  - `renderer.js`: `resolveWhitelistedBgmPath` memvalidasi file di `storage/music/`, menambah input `-stream_loop -1`, filter `sidechaincompress` auto-ducking, `afade`, `amix`, serta fallback tanpa stream audio.
- **Backend (`backend/app/Http/Controllers/Api/MusicController.php`, `ClipController.php`, `routes/api.php`):**
  - Endpoint `GET /api/music` & `GET /api/music/{filename}` dengan validasi basename & `realpath` whitelist `storage/music/`.
  - `ClipController@updateConfig` memvalidasi `subtitle_karaoke`, `subtitle_highlight_color`, dan `bgm` (`enabled`, `track`, `volume`, `ducking`).
- **Frontend (`frontend/src/api.js`, `components/Editor.jsx`):**
  - Toggle Mode Karaoke, color picker, live preview word-level highlight / cue fallback badge, serta hapus `words` saat edit teks manual.
  - Panel BGM (`GET /api/music`), volume slider, dan `<audio loop>` sinkron dengan Play/Pause/Seek video preview.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 130/130**.
  - `npm run build` (`frontend/`): **PASS**.
  - `php artisan test` (`backend/`): gagal koneksi DB `127.0.0.1:3307` (`x7clip_test` / XAMPP MariaDB mati), `php -l` & `route:list --path=api/music` PASS.
- **Status:** Selesai.

## [2026-12-03] Verifikasi Backend Karaoke Subtitle & BGM dengan MariaDB Aktif
- `php artisan test` berhasil penuh setelah MariaDB `127.0.0.1:3307` aktif: **62/62 PASS** (311 assertions).
- `MusicController`: katalog whitelist dan file preview aman terverifikasi.
- `ClipController@updateConfig`: `subtitle_karaoke`, `subtitle_highlight_color`, dan `bgm` (track whitelist, volume, ducking) terverifikasi validasi dan normalisasinya.
- Endpoint render memakai `clip.edit_config_json` yang sama dari DB melalui `RenderJobController` -> Redis `render_clip` -> `consumer.js`, sehingga konfigurasi karaoke/BGM tidak dibuang saat Export.

## [2026-12-03] Kredit Sumber Otomatis (`sc: yt`) & Posisi Subtitle/Hook Bebas (Drag-and-Drop)
- **Worker (`worker/src/captionSanitizer.js`, `youtube.js`, `ninerouter.js`, `consumer.js`):**
  - `sanitizeSocialCaption(text, { channelName })` memformat caption 3 baris (`body\nsc: yt <channel>\nhashtags`), membersihkan duplikat `sc:`/`source:`, memotong body `<= 80` char, dan menempatkan `#namachannel` di awal hashtag.
  - `youtube.js` mengekspos `channel`; `ninerouter.js` & `consumer.js` meneruskan `channelName` ke sanitizer.
- **Worker Overlay (`worker/src/overlayGeometry.js`, `subtitleShift.js`, `renderer.js`):**
  - Helper `overlayGeometry.js` (`resolveOverlayPos`, `defaultSubtitlePos`, `defaultHookPos`, `toPixelAnchor`) menyamakan koordinat `[0.05, 0.95]` dengan frontend.
  - `toAss()` menyisipkan `{\an5\pos(px,py)}` untuk subtitle (termasuk mode karaoke) dan hook banner sesuai `subtitle_pos` & `hook_pos`.
- **Backend (`backend/app/Http/Controllers/Api/ClipController.php`):**
  - Normalisasi & validasi `edit_config.subtitle_pos` dan `edit_config.hook_pos` (`[0.05, 0.95]`).
- **Frontend (`frontend/src/lib/overlayGeometry.js`, `ClipList.jsx`, `Editor.jsx`):**
  - `ClipList.jsx`: tampilkan `suggested_caption` dengan `whitespace-pre-line` + tombol **Salin Caption** 1-klik.
  - `Editor.jsx`: drag-and-drop Pointer Events untuk Subtitle & Hook Banner di atas video preview (dengan magnetic center snap `<= 0.02` & garis bantu) + input presisi `X%`/`Y%` & tombol reset di panel kontrol.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 134/134**.
  - `php artisan test` (`backend/`): **PASS 63/63** (318 assertions).
  - `npm run build` (`frontend/`): **PASS** (2201 modules).
- **Status:** Selesai.

## [2026-12-03] Kontrol Teks Subtitle & Hook Interaktif (`TextOverlayBox`, Ukuran, Lebar Wrap & Mini-Toolbar)
- **Worker (`worker/src/overlayGeometry.js`, `subtitleShift.js`, `renderer.js`):**
  - Tambah `resolveOverlaySize`, `resolveOverlayWidth`, dan `wrapOverlayText` (pemecahan baris deterministik yang menjaga token karaoke `{...}`).
  - `toAss()` dan `renderClip()` mendukung `subtitle_font_size` (`24..110`), `subtitle_max_width` (`0.30..0.95`), `hook_font_size` (`24..120`), dan `hook_max_width` (`0.30..0.95`) beserta `{\an5\pos(px,py)}`.
- **Backend (`backend/app/Http/Controllers/Api/ClipController.php`):**
  - Normalisasi & validasi `subtitle_font_size`, `subtitle_max_width`, `hook_font_size`, dan `hook_max_width`.
- **Frontend (`frontend/src/components/TextOverlayBox.jsx`, `Editor.jsx`):**
  - Komponen modular `TextOverlayBox.jsx` dengan select/deselect, pointer drag + magnetic center snap, 4 handle sudut ubah ukuran huruf, 2 handle sisi ubah lebar wrap, dan *floating mini-toolbar* (`A-`/`A+`, color swatches, Center X, Reset, edit Hook).
  - Sinkronisasi 2 arah dengan panel kanan `Editor.jsx` & payload `patchClipConfig`.
- **Hasil uji:**
  - `npm test` (`worker/`): **PASS 139/139**.
  - `php artisan test` (`backend/`): **PASS 65/65** (342 assertions).
  - `npm run build` (`frontend/`): **PASS**.
- **Status:** Selesai.
