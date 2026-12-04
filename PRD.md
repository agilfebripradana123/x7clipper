# PRD — Web Clipper (YouTube AI Moment Finder & Web Editor)

- **Versi:** 1.0 (MVP)
- **Status:** Draft Siap Eksekusi
- **Target Rilis:** MVP Lokal -> Staging VPS

---

## 1. Ringkasan Produk
Web Clipper adalah aplikasi berbasis web untuk mengubah video YouTube berdurasi panjang (podcast, wawancara, edukasi, commentary) menjadi klip pendek siap tayang (TikTok, Instagram Reels, YouTube Shorts).

Sistem mengekstrak transkrip bertimestamp, mengirimkannya ke LLM melalui **9router** untuk menyeleksi momen dengan *hook* dan konteks paling utuh, memotong segmen video secara parsial, lalu menyediakan **Web Video Editor** agar pengguna dapat menyempurnakan *trim*, rasio aspek (`9:16`), dan *subtitle* sebelum melakukan *final render*.

---

## 2. Masalah & Solusi
- **Masalah:** Mengedit video panjang 30–120 menit secara manual untuk mencari potongan 30–60 detik yang menarik memakan waktu lama, dan mengunduh video penuh beresolusi tinggi memboroskan penyimpanan serta bandwidth.
- **Solusi:** Automasi seleksi momen berbasis transkrip menggunakan AI (9router) dengan pendekatan **Segment-ID Anchoring** agar potongan akurat, dikombinasikan dengan *partial segment download* (`yt-dlp`) dan web editor ringan untuk finalisasi cepat.

---

## 3. Ruang Lingkup (Scope)

### In-Scope (MVP v1.0)
1. Input URL YouTube publik (dan opsi cadangan upload MP4 lokal di fase akhir).
2. Ekstraksi metadata video dan transkrip bertimestamp (Bahasa Indonesia & Inggris).
3. Analisis AI via **9router** dengan strategi *chunking* untuk video berdurasi panjang.
4. Daftar rekomendasi klip lengkap dengan judul saran, skor viral (`1-100`), tipe *hook*, alasan AI, dan rentang waktu.
5. Pemotongan video parsial *on-demand* (hanya segmen yang dipilih/dibuka) lengkap dengan sinkronisasi subtitle mulai dari `00:00`.
6. Web Video Editor: geser batas *trim* awal/akhir, pilih rasio `16:9` atau `9:16` dengan pengaturan posisi *crop* horizontal, serta edit teks & gaya *subtitle*.
7. Proses *final render* asinkron via antrean (Redis) dengan indikator progres dan tautan unduh `.mp4`.

### Out-of-Scope (Fase v2 / Lanjutan)
- Auto face-tracking / active speaker detection (OpenCV/MediaPipe).
- Multi-track timeline editor (B-roll, transisi kompleks, audio mixing multi-layer).
- Auto-publish langsung ke API TikTok/Instagram/YouTube.
- Sistem pembayaran, paket langganan, dan manajemen kuota user.

---

## 4. Alur Pengguna (User Flow)

1. **Input Video:** User menempelkan URL YouTube lalu menekan tombol *Analisis*.
2. **Monitoring Proses:** UI menampilkan progres *real-time* (`Queued -> Mengambil Transkrip -> Analisis AI -> Selesai`).
3. **Review Momen:** User melihat daftar 3–10 klip rekomendasi AI beserta skor viral, ringkasan alasan, dan cuplikan transkripnya.
4. **Siapkan & Edit Klip:** User memilih satu klip -> sistem memotong segmen mentahnya -> klip terbuka di **Web Video Editor**.
5. **Kustomisasi:** User menggeser titik trim, memilih rasio `9:16`, menggeser posisi frame wajah, memperbaiki typo subtitle, dan memilih preset teks.
6. **Export:** User klik *Render Final* -> memantau progress bar -> mengunduh file `.mp4` hasil akhir.

---

## 5. Spesifikasi Fungsional (Functional Requirements)

### FR-1: Input & Validasi Video
- Sistem menerima URL YouTube standar (`youtube.com/watch?v=...`, `youtu.be/...`, `youtube.com/live/...`).
- Sistem mengambil metadata (`title`, `duration_sec`, `thumbnail_url`, ketersediaan subtitle) menggunakan `yt-dlp`.
- Menolak video berdurasi di bawah 1 menit atau URL tidak valid dengan pesan error yang jelas.

### FR-2: Ekstraksi Transkrip & AI Moment Selector (9router)
- Transkrip diambil dari subtitle/auto-caption YouTube dan dipadatkan menjadi segmen kalimat berdurasi 6–10 detik ber-ID (`[S1|0]`, `[S2|7]`, dst.).
- Video berdurasi kurang dari 20 menit dianalisis dalam 1 request; video 20 menit atau lebih dipecah per 15 menit dengan *overlap* 2 menit.
- AI melalui 9router wajib mengembalikan output JSON terstruktur merujuk `start_segment_id` dan `end_segment_id` (bukan menebak detik mentah).
- Sistem melakukan validasi ID segmen, rentang durasi (15–110 detik), padding pengaman (`-0.35s` awal, `+0.50s` akhir), serta deduplikasi klip yang bertumpuk lebih dari 50%.

### FR-3: Smart Clipping & Sinkronisasi Subtitle
- Klip mentah hanya diunduh saat user memilih klip (atau diproses terbatas per proyek) menggunakan `yt-dlp --download-sections` agar tidak mengunduh video penuh.
- FFmpeg merapikan *keyframe* awal potongan agar video tidak membeku (*freeze*) saat diputar di browser.
- Timestamp subtitle dipotong sesuai rentang klip dan digeser mundur sebesar `start_sec` sehingga selalu dimulai di `00:00`.

### FR-4: Web Video Editor (Studio Layout & AI Auto-Editor)
- **Multi-Aspect Ratio Canvas:** Pemilih rasio aspek video (`9:16`, `1:1`, `3:4`, `16:9`) dengan adaptasi geometri Canvas Preview secara dinamis.
- **Full Crop & Blur Background:** Mode `blur_bg` menampilkan background video blur + redup (`gblur=sigma=35,eq=brightness=-0.12` di FFmpeg dan layer video blur di preview browser) dengan video asli utuh di tengah. Mode `full_crop` mendukung pan horizontal `crop_x` (0.0 - 1.0).
- **6 Pilihan Font Viral & Pemilih Terpisah:** Tersedia 6 font open-source tebal (Montserrat ExtraBold, Poppins Black, Anton, Bebas Neue, Oswald Bold, Plus Jakarta Sans ExtraBold) yang dapat dipilih terpisah untuk `hook_font` (banner) dan `subtitle_font` (takarir), identik 100% antara `@font-face` browser dan `libass` FFmpeg.
- **Posisi Subtitle Vertikal & Ukuran Font:** Pilihan 3 posisi (Atas/Tengah/Bawah) dengan margin aman otomatis di bawah Hook Banner saat posisi Atas aktif. Kontrol ukuran font `subtitle_font_size` (32 - 96, default 64) dengan preset cepat (Kecil 44, Sedang 64, Besar 78, Jumbo 92) dan skala proporsional presisi preview vs render.
- **Edit Teks Subtitle per Baris:** Seluruh daftar baris subtitle editable langsung dengan tombol loncat playhead; perubahan teks langsung tercermin di Canvas Preview dan auto-save.
- **Sync Subtitle Offset:** Slider pengaturan delay (-2.0s s/d +2.0s) untuk menyelaraskan bibir dan teks secara real-time.
- **Rekomendasi Caption Gen Z + 3 Hashtag:** AI caption generator bahasa Gen Z santai/relatable diakhiri tepat 3 hashtag relevan, dengan panel editable di tab Export, tombol 1-klik Salin Caption, dan tombol Buat Ulang Caption (`POST /api/clips/{id}/caption`).
- **Interactive CapCut-Style Timeline:**
  - Toolbar ringkas: Play/Pause (`Space`), Split di playhead (`S`), Hapus/Pulihkan segmen (`Delete`/`Backspace`), Undo (`Ctrl+Z`), dan badge durasi final (tanpa batasan durasi kaku, durasi bebas sesuai konteks >= 3s).
  - Interactive ruler & draggable playhead untuk scrubbing halus real-time.
  - Video track dengan drag-to-trim handle (kiri/kanan) pada setiap segmen aktif, klik untuk seleksi segmen, serta tampilan arsir redup untuk segmen nonaktif.
  - Mini subtitle track di bawah track video untuk memandu titik potong di antara kalimat.
- **Auto-Save:** Konfigurasi editor otomatis tersimpan di latar belakang dengan indikator status tanpa tombol manual.

### FR-5: Final Rendering & Export
- Perubahan editor disimpan sebagai konfigurasi JSON (`edit_config_json`).
- Saat user menekan *Export*, backend memasukkan job ke Redis Queue.
- Worker menjalankan FFmpeg untuk memproses `trim/multi-cut concat -> crop/blur -> burn-in ASS subtitle + audio broadcast loudnorm (-14 LUFS)` menggunakan font open-source Montserrat tebal.
- User dapat melihat persentase progres render dan mengunduh file `.mp4` final.
- **Riwayat Proyek & URL State Persistence:**
  - Riwayat 20 proyek terbaru ditampilkan di halaman utama (judul, status badge, jumlah klip, tombol buka & hapus).
  - URL routing (`/projects/:projectId`, `/projects/:projectId/clips/:clipId`) menjaga state saat refresh halaman (F5) dan auto-resume proses polling (analisis, prepare klip, dan render).
- **Natural Boundary & Silence Snapping:**
  - Penanda jeda `[PAUSE Xs]` disisipkan di transkrip untuk memberi batas kalimat alami pada auto-caption tanpa tanda baca.
  - Boundary refiner memundurkan awal klip jika diawali kata sambung gantung dan memajukan penutup klip jika terputus di tengah kalimat.
  - Audio silence snapping (`silencedetect`) mencari celah hening bicara pada rentang bantalan (padBefore 2s / padAfter 3s) agar kata pembuka tidak kepotong dan kalimat akhir tuntas.
- **Upgrade Retensi (Karaoke & BGM Auto-Ducking):**
  - Subtitle Karaoke word-level `.ass` memakai word timestamps asli dari VTT YouTube (`words: [{ text, start, end }]`) jika tersedia, dengan fallback bersih per-cue tanpa mengarang timing.
  - BGM Latar dari folder whitelist `storage/music/` (`.mp3`, `.wav`, `.m4a`, `.ogg`) dengan `sidechaincompress` auto-ducking di FFmpeg dan preview `<audio loop>` sinkron di Web Editor.
- **Kredit Sumber Otomatis & Posisi Overlay Bebas:**
  - `suggested_caption` otomatis menyertakan baris kredit `sc: yt <nama_channel>` (lowercase, tanpa emoticon) dengan format 3 baris (`body`, `sc: yt ...`, `hashtags`) serta tombol salin 1-klik di daftar klip & editor.
  - Posisi Subtitle (`subtitle_pos`), ukuran font (`subtitle_font_size`), lebar wrap (`subtitle_max_width`), serta Hook Banner (`hook_pos`, `hook_font_size`, `hook_max_width`) dapat diatur interaktif lewat `TextOverlayBox` (drag, 4 handle sudut ukuran, 2 handle sisi lebar, *floating mini-toolbar*, dan *magnetic center snap*) di Web Editor dan disinkronkan 1:1 ke render FFmpeg `.ass`.
  - Mode proyek `gaming` menggabungkan sinyal YouTube Heatmap & Audio Energy/Scream Peak (`astats` Z-score) dengan jendela `[peak - 25s, peak + 15s]` untuk menemukan momen `CLUTCH | RAGE | FUNNY | JUMPSCARE | EPIC` (tetap berjalan tanpa transkrip).
  - Vision Facecam Detector memetakan `facecam_box` + `gameplay_focus`, dirender via `gaming_split` (`vstack`) dengan divider & subtitle `seam` di garis sambungan.

### FR-6: Autonomous Auto-Editor Agent (Jalur 1)
- **Vision Framing Sub-Agent:** Ekstraksi 3 frame sampel ringan (15%, 50%, 85%), evaluasi visual via model vision 9router untuk menentukan `layout_mode` (`full_crop` vs `blur_bg`) dan posisi horizontal `crop_x` (0.0 - 1.0) dengan fallback aman.
- **Semantic Cut & Pacing Sub-Agent:** Cue-ID Anchoring (`[C1|start-end]`) dengan deteksi jeda hening `[GAP]`, pemangkasan dead-air/filler bertele-tele (`drop_cue_ids`), buffer bicara 0.15s, dan merge gap <= 0.35s.
- **Self-Verification Loop:** Evaluasi total durasi aktif (target 15s <= duration <= 58s untuk Shorts/Reels). Otomatis meminta iterasi kedua ke 9router jika durasi > 58s.
- **Agent Decision Transparency:** Menyimpan `agent_notes` (framing_reason, pacing_reason, iterations) yang ditampilkan pada Studio Web Editor.

---

## 6. Spesifikasi Non-Fungsional (Non-Functional Requirements)

- **Asinkron:** Tidak ada proses `yt-dlp`, pemanggilan LLM 9router, atau `FFmpeg` yang berjalan sinkron di HTTP request utama.
- **Konsistensi Visual:** Seluruh parameter posisi crop dan teks disimpan dalam persentase (`0.0 - 1.0`) agar posisi hasil render FFmpeg presisi dengan tampilan browser.
- **Manajemen Resource:** Worker membatasi konkurensi render maksimal 1–2 job secara bersamaan per node untuk mencegah CPU 100%.
- **Retensi Penyimpanan:** File sementara (`tmp/`, `raw-clips/`) dijadwalkan terhapus otomatis setelah 24 jam.
- **Resiliensi AI:** Jika JSON dari model utama 9router rusak atau terkena rate-limit, sistem melakukan pembersihan format (strip markdown fence) dan *retry* ke model *fallback*.

---

## 7. Model Data Inti

### Tabel `projects`
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | UUID / BigInt | Primary Key |
| `youtube_url` | String | URL sumber video |
| `content_mode` | String(20) | Mode konten (`regular` / `gaming`) |
| `duration_preset` | String(20) | Target durasi klip (`short` 30-60s / `medium` 1-2m / `long` 2-4m, default `medium`) |
| `video_title` | String | Judul video dari metadata |
| `duration_sec` | Integer | Total durasi video dalam detik |
| `transcript_segments_json` | LongText/JSON | Peta `segmentMap` (`S1 -> {start, end, text}`) |
| `status` | Enum | `queued`, `extracting`, `analyzing`, `ready`, `failed` |
| `error_message` | Text (Nullable) | Detail error jika gagal |

### Tabel `clips`
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | UUID / BigInt | Primary Key |
| `project_id` | FK | Relasi ke `projects` |
| `title` | String | Judul hook dari AI |
| `start_sec` | Float | Detik mulai (sudah dipadding) |
| `end_sec` | Float | Detik akhir (sudah dipadding) |
| `viral_score` | Integer | Skor 1–100 dari AI |
| `hook_type` | String | `contrarian`, `story`, `actionable_tip`, `emotional`, `debate` |
| `ai_reason` | Text | Penjelasan singkat alasan pemilihan momen |
| `suggested_caption` | Text | Saran caption media sosial |
| `raw_clip_path` | String (Nullable) | Path file `.mp4` mentah hasil smart clipping |
| `subtitle_json` | JSON (Nullable) | Array segmen subtitle yang sudah digeser ke `00:00` |
| `edit_config_json` | JSON (Nullable) | Konfigurasi trim, `aspect_ratio`, `crop_x` (`0.0-1.0`), style subtitle |

### Tabel `render_jobs`
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | UUID / BigInt | Primary Key |
| `clip_id` | FK | Relasi ke `clips` |
| `status` | Enum | `queued`, `rendering`, `done`, `failed` |
| `progress_percent` | Integer | Nilai `0` sampai `100` |
| `output_url` | String (Nullable) | Path/URL file `.mp4` hasil akhir |
| `error_message` | Text (Nullable) | Log error FFmpeg jika gagal |

---

## 8. Kriteria Keberhasilan MVP
1. Video podcast 60 menit selesai dianalisis transkripnya oleh 9router dalam waktu di bawah 90 detik tanpa error *timestamp* meleset.
2. Pemotongan klip 60 detik berhasil dilakukan tanpa mengunduh video penuh dan video dapat diputar mulus sejak detik `00:00` (tidak freeze).
3. Hasil render final `9:16` dengan subtitle *burn-in* sesuai dengan pratinjau di Web Video Editor.