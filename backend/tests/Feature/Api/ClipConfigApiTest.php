<?php

namespace Tests\Feature\Api;

use App\Models\Clip;
use App\Models\Project;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ClipConfigApiTest extends TestCase
{
    use RefreshDatabase;

    private function makeClip(array $attributes = []): Clip
    {
        $project = Project::create([
            'youtube_url' => 'https://youtu.be/dQw4w9WgXcQ',
            'video_title' => 'Video Uji Coba',
        ]);

        return $project->clips()->create(array_merge([
            'title' => 'Hook Menarik',
            'start_sec' => 10.0,
            'end_sec' => 40.0,
            'viral_score' => 90,
            'hook_type' => 'story',
        ], $attributes));
    }

    public function test_returns_404_for_unknown_clip(): void
    {
        $this->patchJson('/api/clips/999999/config', [])->assertNotFound();
    }

    public function test_saves_edit_config_and_replaces_subtitles(): void
    {
        $clip = $this->makeClip([
            'edit_config_json' => ['crop_x' => 0.25],
            'subtitle_json' => [['start' => 0, 'end' => 1, 'text' => 'lama']],
        ]);

        $response = $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'trim_start' => 2.5,
                'trim_end' => 18.0,
                'aspect_ratio' => '9:16',
                'crop_x' => 0.7,
                'subtitle' => [
                    'enabled' => true,
                    'position' => 'bottom',
                    'font_size' => 42,
                    'color' => '#FFE066',
                ],
            ],
            'subtitles' => [
                ['start' => 2.5, 'end' => 5.0, 'text' => 'baru satu'],
                ['start' => 5.0, 'end' => 8.25, 'text' => 'baru dua'],
            ],
        ]);

        $response->assertOk()
            ->assertJsonPath('data.id', $clip->id)
            ->assertJsonPath('data.edit_config_json.aspect_ratio', '9:16')
            ->assertJsonPath('data.edit_config_json.crop_x', 0.7)
            ->assertJsonPath('data.edit_config_json.subtitle.font_size', 42)
            ->assertJsonCount(2, 'data.subtitle_json')
            ->assertJsonPath('data.subtitle_json.1.text', 'baru dua');

        $clip->refresh();

        // Partial PATCH: kunci lama yang tidak dikirim tetap dipertahankan.
        $this->assertSame(0.7, $clip->edit_config_json['crop_x']);
        $this->assertSame('9:16', $clip->edit_config_json['aspect_ratio']);
        $this->assertCount(2, $clip->subtitle_json);
    }

    public function test_partial_patch_keeps_existing_subtitles(): void
    {
        $clip = $this->makeClip([
            'subtitle_json' => [['start' => 0, 'end' => 2, 'text' => 'tetap']],
        ]);

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['aspect_ratio' => '16:9'],
        ])->assertOk()
            ->assertJsonPath('data.subtitle_json.0.text', 'tetap');
    }

    public function test_accepts_gaming_split_layout_and_seam_position(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'layout_mode' => 'gaming_split',
                'subtitle_position' => 'seam',
                'gaming' => [
                    'split_ratio' => 0.35,
                    'facecam_position' => 'bottom',
                    'facecam_box' => ['x' => 0.1, 'y' => 0.5, 'w' => 0.2, 'h' => 0.3],
                    'gameplay_focus' => ['x' => 0.5, 'y' => 0.4, 'zoom' => 1.5],
                    'divider_color' => '#FF00AA',
                    'divider_height' => 4,
                ],
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.layout_mode', 'gaming_split')
            ->assertJsonPath('data.edit_config_json.subtitle_position', 'seam')
            ->assertJsonPath('data.edit_config_json.gaming.split_ratio', 0.35)
            ->assertJsonPath('data.edit_config_json.gaming.divider_height', 4);
    }

    public function test_accepts_partial_gaming_config_with_safe_defaults(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'layout_mode' => 'gaming_split',
                'subtitle_position' => 'seam',
                'gaming' => [
                    'split_ratio' => '0.4',
                ],
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.layout_mode', 'gaming_split')
            ->assertJsonPath('data.edit_config_json.subtitle_position', 'seam')
            ->assertJsonPath('data.edit_config_json.gaming.split_ratio', 0.4)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_position', 'top')
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.x', 0.02)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.y', 0.65)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.w', 0.22)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.h', 0.3)
            ->assertJsonPath('data.edit_config_json.gaming.gameplay_focus.zoom', 1.15)
            ->assertJsonPath('data.edit_config_json.gaming.divider_color', '#FFE600')
            ->assertJsonPath('data.edit_config_json.gaming.divider_height', 4);
    }

    public function test_normalizes_facecam_box_overflow_and_numeric_strings(): void
    {
        $clip = $this->makeClip();

        $res = $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'layout_mode' => 'gaming_split',
                'gaming' => [
                    'facecam_box' => [
                        'x' => 0.80,
                        'y' => -0.0001,
                        'w' => 0.20001,
                        'h' => 0.30,
                    ],
                    'divider_height' => '4',
                ],
            ],
        ])->assertOk();

        $gaming = $res->json('data.edit_config_json.gaming');
        $this->assertLessThanOrEqual(1.0, $gaming['facecam_box']['x'] + $gaming['facecam_box']['w']);
        $this->assertGreaterThanOrEqual(0.0, $gaming['facecam_box']['y']);
        $this->assertSame(0, $gaming['facecam_box']['y']);
        $this->assertSame(4, $gaming['divider_height']);
    }

    public function test_accepts_seam_subtitle_position_object(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['subtitle' => ['position' => 'seam']],
        ])->assertOk()->assertJsonPath('data.edit_config_json.subtitle.position', 'seam');
    }

    public function test_clamps_out_of_range_gaming_config(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'layout_mode' => 'gaming_split',
                'gaming' => [
                    'split_ratio' => 0.9,
                    'facecam_box' => ['x' => 0.1, 'y' => 0.5, 'w' => 0.02, 'h' => 0.3],
                    'gameplay_focus' => ['x' => 0.5, 'y' => 0.4, 'zoom' => 3.0],
                    'divider_height' => 20,
                ],
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.gaming.split_ratio', 0.7)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.w', 0.04)
            ->assertJsonPath('data.edit_config_json.gaming.gameplay_focus.zoom', 2.5)
            ->assertJsonPath('data.edit_config_json.gaming.divider_height', 12);
    }

    public function test_accepts_small_facecam_box_wider_split_ratio_and_facecam_fit_contain(): void
    {
        $clip = $this->makeClip();

        $res = $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'layout_mode' => 'gaming_split',
                'gaming' => [
                    'split_ratio' => 0.65,
                    'facecam_fit' => 'contain',
                    'facecam_box' => ['x' => 0.9, 'y' => 0.9, 'w' => 0.05, 'h' => 0.05],
                ],
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.gaming.split_ratio', 0.65)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_fit', 'contain')
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.w', 0.05)
            ->assertJsonPath('data.edit_config_json.gaming.facecam_box.h', 0.05);

        $clip->refresh();
        $gaming = $clip->edit_config_json['gaming'];
        $this->assertSame(0.65, (float) $gaming['split_ratio']);
        $this->assertSame('contain', $gaming['facecam_fit']);
        $this->assertSame(0.05, (float) $gaming['facecam_box']['w']);
        $this->assertSame(0.05, (float) $gaming['facecam_box']['h']);
        $this->assertLessThanOrEqual(1.0, $gaming['facecam_box']['x'] + $gaming['facecam_box']['w']);
        $this->assertLessThanOrEqual(1.0, $gaming['facecam_box']['y'] + $gaming['facecam_box']['h']);
    }

    public function test_accepts_facecam_position_left_and_right(): void
    {
        $clip = $this->makeClip();

        foreach (['left', 'right'] as $position) {
            $this->patchJson("/api/clips/{$clip->id}/config", [
                'edit_config' => ['gaming' => ['facecam_position' => $position]],
            ])->assertOk()
                ->assertJsonPath('data.edit_config_json.gaming.facecam_position', $position);
        }
    }

    public function test_normalizes_facecam_focus_and_clamps_to_bounds(): void
    {
        $clip = $this->makeClip();

        // Default saat tidak dikirim.
        $res = $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['gaming' => ['facecam_position' => 'left']],
        ])->assertOk();

        $this->assertSame(0.5, $res->json('data.edit_config_json.gaming.facecam_focus.x'));
        $this->assertSame(0.5, $res->json('data.edit_config_json.gaming.facecam_focus.y'));
        $this->assertSame(1.0, (float) $res->json('data.edit_config_json.gaming.facecam_focus.zoom'));

        // Out-of-range di-clamp.
        $res = $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'gaming' => [
                    'facecam_focus' => ['x' => -0.5, 'y' => '1.4', 'zoom' => 9],
                ],
            ],
        ])->assertOk();

        $focus = $res->json('data.edit_config_json.gaming.facecam_focus');
        $this->assertSame(0.0, (float) $focus['x']);
        $this->assertSame(1.0, (float) $focus['y']);
        $this->assertSame(2.5, (float) $focus['zoom']);
    }

    public function test_rejects_invalid_facecam_position(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['gaming' => ['facecam_position' => 'diagonal']],
        ])->assertStatus(422)->assertJsonValidationErrors(['edit_config.gaming.facecam_position']);
    }

    public function test_rejects_invalid_layout_mode_and_subtitle_position(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['layout_mode' => 'mosaic', 'subtitle_position' => 'diagonal'],
        ])->assertStatus(422)->assertJsonValidationErrors([
            'edit_config.layout_mode',
            'edit_config.subtitle_position',
        ]);
    }

    public function test_rejects_invalid_aspect_ratio_and_crop(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['aspect_ratio' => '21:9', 'crop_x' => 1.4],
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['edit_config.aspect_ratio', 'edit_config.crop_x']);
    }

    public function test_accepts_all_valid_aspect_ratios_and_subtitle_font_size(): void
    {
        $clip = $this->makeClip();

        foreach (['9:16', '1:1', '3:4', '16:9'] as $ratio) {
            $this->patchJson("/api/clips/{$clip->id}/config", [
                'edit_config' => [
                    'aspect_ratio' => $ratio,
                    'subtitle_font_size' => 64,
                ],
            ])->assertOk()
                ->assertJsonPath('data.edit_config_json.aspect_ratio', $ratio)
                ->assertJsonPath('data.edit_config_json.subtitle_font_size', 64);
        }
    }

    public function test_rejects_trim_outside_clip_duration(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['trim_start' => 10, 'trim_end' => 45],
        ])->assertStatus(422)
            ->assertJsonValidationErrors(['edit_config.trim_end']);
    }

    public function test_rejects_reversed_subtitle_range(): void
    {
        $clip = $this->makeClip();

        $res = $this->patchJson("/api/clips/{$clip->id}/config", [
            'subtitles' => [['start' => 5, 'end' => 3, 'text' => 'salah']],
        ]);
        $res->assertStatus(422)
            ->assertJsonValidationErrors(['subtitles.0.end']);

        $errorMsg = $res->json('errors')['subtitles.0.end'][0] ?? '';
        $this->assertStringContainsString('baris subtitle #1', $errorMsg);
    }

    public function test_subtitles_with_empty_text_is_cleaned_and_returns_200(): void
    {
        $clip = $this->makeClip();

        $response = $this->patchJson("/api/clips/{$clip->id}/config", [
            'subtitles' => [
                ['start' => 1.0, 'end' => 3.0, 'text' => 'baris satu'],
                ['start' => 3.0, 'end' => 5.0, 'text' => '   '],
                ['start' => 5.0, 'end' => 7.0, 'text' => 'baris tiga'],
            ],
        ]);

        $response->assertOk()
            ->assertJsonCount(2, 'data.subtitle_json')
            ->assertJsonPath('data.subtitle_json.0.text', 'baris satu')
            ->assertJsonPath('data.subtitle_json.1.text', 'baris tiga');

        $clip->refresh();
        $this->assertCount(2, $clip->subtitle_json);
    }

    public function test_subtitles_with_zero_start_and_zero_end_adjusted_and_returns_200(): void
    {
        $clip = $this->makeClip();

        $response = $this->patchJson("/api/clips/{$clip->id}/config", [
            'subtitles' => [
                ['start' => 0, 'end' => 0, 'text' => 'cue awal video'],
            ],
        ]);

        $response->assertOk()
            ->assertJsonCount(1, 'data.subtitle_json')
            ->assertJsonPath('data.subtitle_json.0.start', 0)
            ->assertJsonPath('data.subtitle_json.0.end', 0.05)
            ->assertJsonPath('data.subtitle_json.0.text', 'cue awal video');

        $clip->refresh();
        $this->assertSame(0.0, (float) $clip->subtitle_json[0]['start']);
        $this->assertSame(0.05, (float) $clip->subtitle_json[0]['end']);
    }

    public function test_project_show_exposes_editor_state(): void
    {
        $clip = $this->makeClip([
            'edit_config_json' => ['aspect_ratio' => '9:16', 'crop_x' => 0.5],
        ]);

        $this->getJson("/api/projects/{$clip->project_id}")
            ->assertOk()
            ->assertJsonPath('data.clips.0.edit_config_json.aspect_ratio', '9:16')
            ->assertJsonPath('data.clips.0.subtitle_json', null);
    }

    public function test_accepts_karaoke_highlight_and_valid_bgm_config(): void
    {
        $clip = $this->makeClip();
        $musicDir = dirname(base_path()).DIRECTORY_SEPARATOR.'storage'.DIRECTORY_SEPARATOR.'music';
        $trackFile = $musicDir.DIRECTORY_SEPARATOR.'bgm-test.mp3';
        file_put_contents($trackFile, 'audio');

        try {
            $this->patchJson("/api/clips/{$clip->id}/config", [
                'edit_config' => [
                    'subtitle_karaoke' => true,
                    'subtitle_highlight_color' => '#00ff88',
                    'bgm' => [
                        'enabled' => true,
                        'track' => 'bgm-test.mp3',
                        'volume' => 0.35,
                        'ducking' => true,
                    ],
                ],
            ])->assertOk()
                ->assertJsonPath('data.edit_config_json.subtitle_karaoke', true)
                ->assertJsonPath('data.edit_config_json.subtitle_highlight_color', '#00FF88')
                ->assertJsonPath('data.edit_config_json.bgm.track', 'bgm-test.mp3')
                ->assertJsonPath('data.edit_config_json.bgm.volume', 0.35);
        } finally {
            @unlink($trackFile);
        }
    }

    public function test_rejects_missing_or_traversal_bgm_track(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['bgm' => ['enabled' => true, 'track' => '../secret.mp3']],
        ])->assertStatus(422)->assertJsonValidationErrors(['edit_config.bgm.track']);

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => ['bgm' => ['enabled' => true, 'track' => 'missing.mp3']],
        ])->assertStatus(422)->assertJsonValidationErrors(['edit_config.bgm.track']);
    }

    public function test_saves_and_clamps_subtitle_and_hook_positions(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'subtitle_pos' => ['x' => 0.3, 'y' => 0.65],
                'hook_pos' => ['x' => 0.01, 'y' => 0.99],
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.subtitle_pos.x', 0.3)
            ->assertJsonPath('data.edit_config_json.subtitle_pos.y', 0.65)
            ->assertJsonPath('data.edit_config_json.hook_pos.x', 0.05)
            ->assertJsonPath('data.edit_config_json.hook_pos.y', 0.95);

        $clip->refresh();
        $this->assertSame(0.3, $clip->edit_config_json['subtitle_pos']['x']);
        $this->assertSame(0.95, $clip->edit_config_json['hook_pos']['y']);
    }

    public function test_accepts_and_defaults_subtitle_and_hook_size_and_width(): void
    {
        $clip = $this->makeClip();

        $res = $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'subtitle_font_size' => 24,
                'hook_font_size' => 120,
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.subtitle_font_size', 24)
            ->assertJsonPath('data.edit_config_json.hook_font_size', 120)
            ->assertJsonPath('data.edit_config_json.subtitle_max_width', 0.86)
            ->assertJsonPath('data.edit_config_json.hook_max_width', 0.86);

        $clip->refresh();
        $this->assertSame(24, $clip->edit_config_json['subtitle_font_size']);
        $this->assertSame(120, $clip->edit_config_json['hook_font_size']);
        $this->assertSame(0.86, (float) $clip->edit_config_json['subtitle_max_width']);
        $this->assertSame(0.86, (float) $clip->edit_config_json['hook_max_width']);

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'subtitle_font_size' => 110,
                'subtitle_max_width' => 0.30,
                'hook_font_size' => 24,
                'hook_max_width' => 0.95,
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.subtitle_font_size', 110)
            ->assertJsonPath('data.edit_config_json.subtitle_max_width', 0.3)
            ->assertJsonPath('data.edit_config_json.hook_font_size', 24)
            ->assertJsonPath('data.edit_config_json.hook_max_width', 0.95);
    }

    public function test_clamps_out_of_range_subtitle_and_hook_size_and_width(): void
    {
        $clip = $this->makeClip();

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'subtitle_font_size' => 10,
                'subtitle_max_width' => 0.1,
                'hook_font_size' => 200,
                'hook_max_width' => 1.5,
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.subtitle_font_size', 24)
            ->assertJsonPath('data.edit_config_json.subtitle_max_width', 0.3)
            ->assertJsonPath('data.edit_config_json.hook_font_size', 120)
            ->assertJsonPath('data.edit_config_json.hook_max_width', 0.95);

        $this->patchJson("/api/clips/{$clip->id}/config", [
            'edit_config' => [
                'subtitle_font_size' => 150,
                'subtitle_max_width' => 1.2,
                'hook_font_size' => 12,
                'hook_max_width' => 0.2,
            ],
        ])->assertOk()
            ->assertJsonPath('data.edit_config_json.subtitle_font_size', 110)
            ->assertJsonPath('data.edit_config_json.subtitle_max_width', 0.95)
            ->assertJsonPath('data.edit_config_json.hook_font_size', 24)
            ->assertJsonPath('data.edit_config_json.hook_max_width', 0.3);
    }
}
