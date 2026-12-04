<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Clip;
use App\Support\JobQueue;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Throwable;

class ClipController extends Controller
{
    public function prepare(Request $request, Clip $clip): JsonResponse
    {
        $force = (bool) $request->input('force', false);

        if (
            ! $force
            && $clip->prepare_status === 'ready'
            && $clip->raw_clip_path !== null
            && is_file($clip->raw_clip_path)
        ) {
            return $this->clipResponse($clip, 200);
        }

        if (! $force && $clip->prepare_status === 'preparing') {
            return $this->clipResponse($clip, 202);
        }

        $clip->update([
            'prepare_status' => 'preparing',
            'prepare_error' => null,
        ]);

        try {
            JobQueue::push('prepare_clip', [
                'clip_id' => $clip->id,
                'force' => $force,
            ]);
        } catch (Throwable $e) {
            $clip->update([
                'prepare_status' => 'failed',
                'prepare_error' => 'Failed to enqueue prepare job: '.$e->getMessage(),
            ]);

            return $this->clipResponse($clip, 503);
        }

        return $this->clipResponse($clip, 202);
    }

    public function updateConfig(Request $request, Clip $clip): JsonResponse
    {
        if ($request->has('subtitles') && is_array($request->input('subtitles'))) {
            $rawSubs = $request->input('subtitles');
            $normalizedSubs = [];

            foreach ($rawSubs as $cue) {
                if (! is_array($cue)) {
                    continue;
                }

                $text = isset($cue['text']) ? trim((string) $cue['text']) : '';
                if ($text === '') {
                    continue;
                }

                $start = isset($cue['start']) && is_numeric($cue['start'])
                    ? max(0.0, (float) $cue['start'])
                    : (isset($cue['start']) ? $cue['start'] : 0.0);
                $end = isset($cue['end']) && is_numeric($cue['end'])
                    ? max(0.0, (float) $cue['end'])
                    : (isset($cue['end']) ? $cue['end'] : 0.0);

                if (is_numeric($start) && is_numeric($end) && (float) $start >= 0 && (float) $end >= 0) {
                    if ((float) $end <= (float) $start) {
                        if ((float) $start == 0.0 && (float) $end == 0.0) {
                            $end = round((float) $start + 0.05, 3);
                        }
                    }
                    $start = round((float) $start, 3);
                    $end = is_numeric($end) ? round((float) $end, 3) : $end;
                }

                $item = [
                    'start' => $start,
                    'end' => $end,
                    'text' => $text,
                ];

                if (array_key_exists('id', $cue) && $cue['id'] !== null) {
                    $item['id'] = $cue['id'];
                }

                $normalizedSubs[] = $item;
            }

            $request->merge(['subtitles' => $normalizedSubs]);
        }

        $editConfigInput = $request->input('edit_config');
        if (is_array($editConfigInput) && isset($editConfigInput['gaming']) && is_array($editConfigInput['gaming'])) {
            $g = $editConfigInput['gaming'];
            $clamp = static fn (float $v, float $min, float $max): float => round(max($min, min($max, $v)), 4);

            $splitRatio = is_numeric($g['split_ratio'] ?? null)
                ? $clamp((float) $g['split_ratio'], 0.15, 0.70)
                : 0.35;

            $facecamPosition = array_key_exists('facecam_position', $g)
                ? $g['facecam_position']
                : 'top';

            $facecamFit = array_key_exists('facecam_fit', $g)
                ? $g['facecam_fit']
                : 'cover';

            $facecamFocus = is_array($g['facecam_focus'] ?? null) ? $g['facecam_focus'] : [];
            $facecamFocusX = is_numeric($facecamFocus['x'] ?? null) ? $clamp((float) $facecamFocus['x'], 0.0, 1.0) : 0.5;
            $facecamFocusY = is_numeric($facecamFocus['y'] ?? null) ? $clamp((float) $facecamFocus['y'], 0.0, 1.0) : 0.5;
            $facecamFocusZoom = is_numeric($facecamFocus['zoom'] ?? null) ? $clamp((float) $facecamFocus['zoom'], 1.0, 2.5) : 1.0;

            $box = is_array($g['facecam_box'] ?? null) ? $g['facecam_box'] : [];
            $boxW = is_numeric($box['w'] ?? null) ? $clamp((float) $box['w'], 0.04, 1.0) : 0.22;
            $boxH = is_numeric($box['h'] ?? null) ? $clamp((float) $box['h'], 0.04, 1.0) : 0.30;
            $boxX = is_numeric($box['x'] ?? null) ? $clamp((float) $box['x'], 0.0, max(0.0, round(1.0 - $boxW, 4))) : 0.02;
            $boxY = is_numeric($box['y'] ?? null) ? $clamp((float) $box['y'], 0.0, max(0.0, round(1.0 - $boxH, 4))) : 0.65;

            $focus = is_array($g['gameplay_focus'] ?? null) ? $g['gameplay_focus'] : [];
            $focusX = is_numeric($focus['x'] ?? null) ? $clamp((float) $focus['x'], 0.0, 1.0) : 0.5;
            $focusY = is_numeric($focus['y'] ?? null) ? $clamp((float) $focus['y'], 0.0, 1.0) : 0.5;
            $focusZoom = is_numeric($focus['zoom'] ?? null) ? $clamp((float) $focus['zoom'], 1.0, 2.5) : 1.15;

            $dividerColor = (is_string($g['divider_color'] ?? null) && preg_match('/^#[0-9A-Fa-f]{6}$/', $g['divider_color']))
                ? $g['divider_color']
                : '#FFE600';

            $dividerHeight = is_numeric($g['divider_height'] ?? null)
                ? max(0, min(12, (int) $g['divider_height']))
                : 4;

            $editConfigInput['gaming'] = [
                'split_ratio' => $splitRatio,
                'facecam_position' => $facecamPosition,
                'facecam_fit' => $facecamFit,
                'facecam_focus' => [
                    'x' => $facecamFocusX,
                    'y' => $facecamFocusY,
                    'zoom' => $facecamFocusZoom,
                ],
                'facecam_box' => [
                    'x' => $boxX,
                    'y' => $boxY,
                    'w' => $boxW,
                    'h' => $boxH,
                ],
                'gameplay_focus' => [
                    'x' => $focusX,
                    'y' => $focusY,
                    'zoom' => $focusZoom,
                ],
                'divider_color' => $dividerColor,
                'divider_height' => $dividerHeight,
            ];

            $request->merge(['edit_config' => $editConfigInput]);
        }

        $editConfigInput = $request->input('edit_config');
        if (is_array($editConfigInput)) {
            $clampPos = static fn (float $v): float => round(max(0.05, min(0.95, $v)), 4);
            foreach (['subtitle_pos', 'hook_pos'] as $posKey) {
                if (isset($editConfigInput[$posKey]) && is_array($editConfigInput[$posKey])) {
                    $pos = $editConfigInput[$posKey];
                    if (is_numeric($pos['x'] ?? null)) {
                        $pos['x'] = $clampPos((float) $pos['x']);
                    }
                    if (is_numeric($pos['y'] ?? null)) {
                        $pos['y'] = $clampPos((float) $pos['y']);
                    }
                    $editConfigInput[$posKey] = $pos;
                }
            }
            $editConfigInput = $this->normalizeEditorConfig($editConfigInput);
            $request->merge(['edit_config' => $editConfigInput]);
        }

        $validator = \Illuminate\Support\Facades\Validator::make($request->all(), [
            'edit_config' => ['sometimes', 'array'],
            'edit_config.trim_start' => ['sometimes', 'numeric', 'min:0'],
            'edit_config.trim_end' => ['sometimes', 'numeric', 'min:0'],
            'edit_config.aspect_ratio' => ['sometimes', Rule::in(['9:16', '1:1', '3:4', '16:9'])],
            'edit_config.crop_x' => ['sometimes', 'numeric', 'between:0,1'],
            'edit_config.layout_mode' => ['sometimes', Rule::in(['crop', 'blur', 'full_crop', 'blur_bg', 'gaming_split'])],
            'edit_config.preset' => ['sometimes', 'nullable', 'string', 'max:64'],
            'edit_config.hook_banner' => ['sometimes', 'array'],
            'edit_config.hook_banner.enabled' => ['sometimes', 'boolean'],
            'edit_config.hook_banner.text' => ['sometimes', 'nullable', 'string', 'max:255'],
            'edit_config.subtitle_position' => ['sometimes', Rule::in(['top', 'middle', 'bottom', 'seam'])],
            'edit_config.subtitle_pos' => ['sometimes', 'nullable', 'array'],
            'edit_config.subtitle_pos.x' => ['required_with:edit_config.subtitle_pos', 'numeric', 'between:0.05,0.95'],
            'edit_config.subtitle_pos.y' => ['required_with:edit_config.subtitle_pos', 'numeric', 'between:0.05,0.95'],
            'edit_config.hook_pos' => ['sometimes', 'nullable', 'array'],
            'edit_config.hook_pos.x' => ['required_with:edit_config.hook_pos', 'numeric', 'between:0.05,0.95'],
            'edit_config.hook_pos.y' => ['required_with:edit_config.hook_pos', 'numeric', 'between:0.05,0.95'],
            'edit_config.subtitle_offset_sec' => ['sometimes', 'numeric', 'between:-2,2'],
            'edit_config.subtitle_font_size' => ['sometimes', 'integer', 'between:24,110'],
            'edit_config.subtitle_max_width' => ['sometimes', 'numeric', 'between:0.30,0.95'],
            'edit_config.hook_font_size' => ['sometimes', 'integer', 'between:24,120'],
            'edit_config.hook_max_width' => ['sometimes', 'numeric', 'between:0.30,0.95'],
            'edit_config.subtitle_karaoke' => ['sometimes', 'boolean'],
            'edit_config.subtitle_highlight_color' => ['sometimes', 'nullable', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'edit_config.bgm' => ['sometimes', 'array'],
            'edit_config.bgm.enabled' => ['sometimes', 'boolean'],
            'edit_config.bgm.track' => ['sometimes', 'nullable', 'string', 'max:255', function (string $attribute, mixed $value, \Closure $fail): void {
                if ($value === null || $value === '') {
                    return;
                }
                if (!is_string($value) || $value !== basename($value) || !preg_match('/\A[a-zA-Z0-9._-]+\.(mp3|wav|m4a|aac|ogg)\z/i', $value)) {
                    $fail('Track musik BGM tidak valid.');
                    return;
                }
                $musicPath = dirname(base_path()).DIRECTORY_SEPARATOR.'storage'.DIRECTORY_SEPARATOR.'music'.DIRECTORY_SEPARATOR.$value;
                if (!is_file($musicPath)) {
                    $fail('File musik BGM tidak ditemukan.');
                }
            }],
            'edit_config.bgm.volume' => ['sometimes', 'numeric', 'between:0,1'],
            'edit_config.bgm.ducking' => ['sometimes', 'boolean'],
            'edit_config.hook_font' => ['sometimes', Rule::in(['montserrat', 'poppins', 'anton', 'bebas', 'oswald', 'jakarta'])],
            'edit_config.subtitle_font' => ['sometimes', Rule::in(['montserrat', 'poppins', 'anton', 'bebas', 'oswald', 'jakarta'])],
            'edit_config.cuts' => ['sometimes', 'array'],
            'edit_config.cuts.*.start' => ['required_with:edit_config.cuts', 'numeric', 'min:0'],
            'edit_config.cuts.*.end' => ['required_with:edit_config.cuts', 'numeric', 'min:0'],
            'edit_config.cuts.*.active' => ['sometimes', 'boolean'],
            'edit_config.cuts.*.id' => ['sometimes'],
            'edit_config.agent_notes' => ['sometimes', 'nullable', 'array'],
            'edit_config.subtitle' => ['sometimes', 'array'],
            'edit_config.subtitle.enabled' => ['sometimes', 'boolean'],
            'edit_config.subtitle.position' => ['sometimes', Rule::in(['top', 'middle', 'bottom', 'seam'])],
            'edit_config.subtitle.font_size' => ['sometimes', 'integer', 'between:8,200'],
            'edit_config.subtitle.color' => ['sometimes', 'string', 'max:32'],
            'edit_config.subtitle.highlight_color' => ['sometimes', 'nullable', 'string', 'max:32'],
            'edit_config.subtitle.highlight_keywords' => ['sometimes', 'nullable', 'array'],
            'edit_config.subtitle.offset_sec' => ['sometimes', 'numeric', 'between:-2,2'],
            'edit_config.gaming' => ['sometimes', 'array'],
            'edit_config.gaming.split_ratio' => ['sometimes', 'numeric', 'between:0.15,0.70'],
            'edit_config.gaming.facecam_position' => ['sometimes', Rule::in(['top', 'bottom', 'left', 'right'])],
            'edit_config.gaming.facecam_fit' => ['sometimes', Rule::in(['cover', 'contain'])],
            'edit_config.gaming.facecam_focus' => ['sometimes', 'array'],
            'edit_config.gaming.facecam_focus.x' => ['required_with:edit_config.gaming.facecam_focus', 'numeric', 'between:0,1'],
            'edit_config.gaming.facecam_focus.y' => ['required_with:edit_config.gaming.facecam_focus', 'numeric', 'between:0,1'],
            'edit_config.gaming.facecam_focus.zoom' => ['required_with:edit_config.gaming.facecam_focus', 'numeric', 'between:1.0,2.5'],
            'edit_config.gaming.facecam_box' => ['sometimes', 'array'],
            'edit_config.gaming.facecam_box.x' => ['required_with:edit_config.gaming.facecam_box', 'numeric', 'between:0,1'],
            'edit_config.gaming.facecam_box.y' => ['required_with:edit_config.gaming.facecam_box', 'numeric', 'between:0,1'],
            'edit_config.gaming.facecam_box.w' => ['required_with:edit_config.gaming.facecam_box', 'numeric', 'between:0.04,1'],
            'edit_config.gaming.facecam_box.h' => ['required_with:edit_config.gaming.facecam_box', 'numeric', 'between:0.04,1'],
            'edit_config.gaming.gameplay_focus' => ['sometimes', 'array'],
            'edit_config.gaming.gameplay_focus.x' => ['required_with:edit_config.gaming.gameplay_focus', 'numeric', 'between:0,1'],
            'edit_config.gaming.gameplay_focus.y' => ['required_with:edit_config.gaming.gameplay_focus', 'numeric', 'between:0,1'],
            'edit_config.gaming.gameplay_focus.zoom' => ['required_with:edit_config.gaming.gameplay_focus', 'numeric', 'between:1.0,2.5'],
            'edit_config.gaming.divider_color' => ['sometimes', 'string', 'max:32'],
            'edit_config.gaming.divider_height' => ['sometimes', 'integer', 'between:0,12'],
            'suggested_caption' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'subtitles' => ['sometimes', 'array', 'max:2000'],
            'subtitles.*.id' => ['sometimes', 'nullable'],
            'subtitles.*.start' => ['required', 'numeric', 'min:0'],
            'subtitles.*.end' => ['required', 'numeric', 'gte:subtitles.*.start'],
            'subtitles.*.text' => ['nullable', 'string', 'max:500'],
        ], [
            'subtitles.*.start.required' => 'Waktu awal subtitle baris #:position wajib diisi.',
            'subtitles.*.start.numeric' => 'Waktu awal subtitle baris #:position harus berupa angka.',
            'subtitles.*.start.min' => 'Waktu awal subtitle baris #:position tidak boleh bernilai negatif.',
            'subtitles.*.end.required' => 'Waktu akhir subtitle baris #:position wajib diisi.',
            'subtitles.*.end.numeric' => 'Waktu akhir subtitle baris #:position harus berupa angka.',
            'subtitles.*.end.gte' => 'Periksa baris subtitle #:position: waktu akhir harus lebih besar atau sama dengan waktu awal.',
            'subtitles.*.text.max' => 'Periksa baris subtitle #:position: teks melebihi batas 500 karakter.',
        ]);

        if ($validator->fails()) {
            $formattedErrors = [];
            foreach ($validator->errors()->messages() as $field => $messages) {
                if (preg_match('/^subtitles\.(\d+)\.(.+)$/', $field, $matches)) {
                    $rowNum = ((int) $matches[1]) + 1;
                    $col = $matches[2];
                    $formattedErrors[$field] = array_map(function ($msg) use ($rowNum, $col) {
                        if (str_contains($msg, "baris #{$rowNum}") || str_contains($msg, "baris subtitle #{$rowNum}")) {
                            return $msg;
                        }
                        return "Periksa baris subtitle #{$rowNum} ({$col}): {$msg}";
                    }, $messages);
                } else {
                    $formattedErrors[$field] = $messages;
                }
            }

            throw ValidationException::withMessages($formattedErrors);
        }

        $validated = $validator->validated();

        $config = array_merge($clip->edit_config_json ?? [], $request->input('edit_config', []));
        if (! array_key_exists('subtitle_max_width', $config)) {
            $config['subtitle_max_width'] = 0.86;
        }
        if (! array_key_exists('hook_max_width', $config)) {
            $config['hook_max_width'] = 0.86;
        }
        $duration = round((float) $clip->end_sec - (float) $clip->start_sec, 3);
        // Silence snapping (padBefore 2s + padAfter 3s) dapat memperpanjang durasi aktual klip mentah hingga +6s
        $maxDuration = $duration + 6.0;
        $trimStart = (float) ($config['trim_start'] ?? 0);
        $trimEnd = (float) ($config['trim_end'] ?? $duration);

        $errors = [];

        if ($trimEnd <= $trimStart) {
            $errors['edit_config.trim_end'] = 'trim_end harus lebih besar dari trim_start.';
        } elseif ($trimStart > $maxDuration || $trimEnd > $maxDuration) {
            $errors['edit_config.trim_end'] = "Rentang trim melebihi durasi klip ({$duration} detik).";
        }

        if (isset($config['cuts']) && is_array($config['cuts'])) {
            foreach ($config['cuts'] as $index => $cut) {
                $cStart = (float) ($cut['start'] ?? 0);
                $cEnd = (float) ($cut['end'] ?? 0);
                if ($cEnd <= $cStart) {
                    $errors["edit_config.cuts.{$index}.end"] = 'end potongan harus lebih besar dari start.';
                } elseif ($cStart > $maxDuration || $cEnd > $maxDuration) {
                    $errors["edit_config.cuts.{$index}.end"] = "Potongan melebihi durasi klip ({$duration} detik).";
                }
            }
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        $updateData = [
            'edit_config_json' => $config === [] ? null : $config,
            'subtitle_json' => array_key_exists('subtitles', $validated)
                ? array_values($validated['subtitles'])
                : $clip->subtitle_json,
        ];

        if (array_key_exists('suggested_caption', $validated)) {
            $updateData['suggested_caption'] = $validated['suggested_caption'];
        }

        $clip->update($updateData);

        return response()->json([
            'data' => [
                'id' => $clip->id,
                'edit_config_json' => $clip->edit_config_json,
                'subtitle_json' => $clip->subtitle_json,
                'suggested_caption' => $clip->suggested_caption,
            ],
        ]);
    }

    public function generateCaption(Clip $clip): JsonResponse
    {
        $transcript = '';
        if (is_array($clip->subtitle_json)) {
            $texts = array_column($clip->subtitle_json, 'text');
            $transcript = implode(' ', array_filter($texts));
        }

        $baseUrl = config('services.ninerouter.base_url');
        $apiKey = config('services.ninerouter.api_key');
        $model = config('services.ninerouter.model');

        if (empty($baseUrl) || empty($apiKey)) {
            return response()->json([
                'message' => 'Gagal terhubung ke 9router: API Key atau Base URL belum dikonfigurasi.',
            ], 502);
        }

        try {
            $response = \Illuminate\Support\Facades\Http::timeout(30)
                ->withToken($apiKey)
                ->post(rtrim($baseUrl, '/').'/chat/completions', [
                    'model' => $model,
                    'temperature' => 0.85,
                    'messages' => [
                        [
                            'role' => 'system',
                            'content' => "Kamu adalah Social Media Caption Specialist untuk TikTok, Instagram Reels, dan YouTube Shorts Gen Z Indonesia.\nBuat 1 caption media sosial menggunakan huruf kecil semua (lowercase), santai natural, relatable, punchy, ga kaku/baku sesuai isi spesifik transkrip klip tersebut (gaya Gen Z santai, ada hook/reaksi pembuka yang memancing rasa penasaran, pancingan diskusi di kolom komentar, dan diakhiri TEPAT 3 hashtag relevan). DILARANG KERAS menggunakan emoji atau emoticon dalam bentuk apa pun.\nContoh format:\n[Reaksi/hook santai relate]\n[1-2 kalimat esensi klip + pancingan komen]\n\n#hashtag1 #hashtag2 #hashtag3\nOutput HANYA teks caption mentah tanpa pembungkus tanda kutip.",
                        ],
                        [
                            'role' => 'user',
                            'content' => "Judul Klip: {$clip->title}\nTranskrip Lengkap:\n{$transcript}",
                        ],
                    ],
                ]);

            if (! $response->successful()) {
                $errDetail = $response->body() ?: "HTTP {$response->status()}";
                return response()->json([
                    'message' => 'Gagal terhubung ke 9router: ' . substr($errDetail, 0, 200),
                ], 502);
            }

            $caption = trim($response->json('choices.0.message.content', ''));
            $caption = trim($caption, "\"' \t\n\r\0\x0B");
            $caption = preg_replace('/[\\x{1F1E6}-\\x{1F1FF}\\x{1F300}-\\x{1FAFF}\\x{2600}-\\x{27BF}\\x{FE0E}\\x{FE0F}\\x{200D}]/u', '', $caption) ?? $caption;
            $caption = preg_replace('/(?::\'\\(|[:;][\\-]?[)(DPpv]|[xX][dD]|<3|T_T|\\^_\\^|o_o)/u', '', $caption) ?? $caption;
            $caption = mb_strtolower($caption, 'UTF-8');
            $caption = preg_replace('/\\s+/u', ' ', trim($caption)) ?? trim($caption);

            if (empty($caption)) {
                return response()->json([
                    'message' => 'Gagal terhubung ke 9router: Respons caption kosong.',
                ], 502);
            }

            $clip->update(['suggested_caption' => $caption]);

            return response()->json([
                'data' => [
                    'id' => $clip->id,
                    'suggested_caption' => $clip->suggested_caption,
                ],
            ]);
        } catch (Throwable $e) {
            return response()->json([
                'message' => 'Gagal terhubung ke 9router: ' . $e->getMessage(),
            ], 502);
        }
    }

    public function video(Clip $clip)
    {
        if ($clip->raw_clip_path === null || ! is_file($clip->raw_clip_path)) {
            abort(404, 'Raw clip belum tersedia.');
        }

        if (! app()->runningUnitTests() && ob_get_level()) {
            ob_end_clean();
        }

        return response()->file($clip->raw_clip_path, [
            'Content-Type' => 'video/mp4',
            'Accept-Ranges' => 'bytes',
            'Cache-Control' => 'no-cache, no-store, must-revalidate',
        ]);
    }

    private function normalizeEditorConfig(array $config): array
    {
        if (array_key_exists('subtitle_font_size', $config) && is_numeric($config['subtitle_font_size'])) {
            $config['subtitle_font_size'] = max(24, min(110, (int) round((float) $config['subtitle_font_size'])));
        }

        if (array_key_exists('hook_font_size', $config) && is_numeric($config['hook_font_size'])) {
            $config['hook_font_size'] = max(24, min(120, (int) round((float) $config['hook_font_size'])));
        }

        if (array_key_exists('subtitle_max_width', $config)) {
            $config['subtitle_max_width'] = is_numeric($config['subtitle_max_width'])
                ? round(max(0.30, min(0.95, (float) $config['subtitle_max_width'])), 4)
                : 0.86;
        }

        if (array_key_exists('hook_max_width', $config)) {
            $config['hook_max_width'] = is_numeric($config['hook_max_width'])
                ? round(max(0.30, min(0.95, (float) $config['hook_max_width'])), 4)
                : 0.86;
        }

        if (array_key_exists('subtitle_karaoke', $config)) {
            $config['subtitle_karaoke'] = filter_var($config['subtitle_karaoke'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) ?? false;
        }

        if (isset($config['subtitle_highlight_color']) && is_string($config['subtitle_highlight_color'])) {
            $config['subtitle_highlight_color'] = strtoupper(trim($config['subtitle_highlight_color']));
        }

        if (isset($config['bgm']) && is_array($config['bgm'])) {
            $bgm = $config['bgm'];
            $track = isset($bgm['track']) && is_string($bgm['track']) ? trim($bgm['track']) : null;
            $config['bgm'] = [
                'enabled' => filter_var($bgm['enabled'] ?? false, FILTER_VALIDATE_BOOLEAN),
                'track' => ($track === '' || $track === null) ? null : $track,
                'volume' => is_numeric($bgm['volume'] ?? null)
                    ? round(max(0.0, min(1.0, (float) $bgm['volume'])), 3)
                    : 0.25,
                'ducking' => filter_var($bgm['ducking'] ?? true, FILTER_VALIDATE_BOOLEAN),
            ];
        }

        return $config;
    }

    private function clipResponse(Clip $clip, int $status): JsonResponse
    {
        return response()->json([
            'data' => [
                'id' => $clip->id,
                'prepare_status' => $clip->prepare_status,
                'prepare_error' => $clip->prepare_error,
                'raw_clip_path' => $clip->raw_clip_path,
            ],
        ], $status);
    }
}
