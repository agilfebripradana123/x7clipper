<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class ProjectApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Redis::connection()->del('x7:jobs');
    }

    protected function tearDown(): void
    {
        Redis::connection()->del('x7:jobs');

        parent::tearDown();
    }

    public function test_invalid_url_returns_422_and_pushes_no_job(): void
    {
        $response = $this->postJson('/api/projects', [
            'youtube_url' => 'https://vimeo.com/123456789',
        ]);

        $response->assertStatus(422);
        $this->assertDatabaseCount('projects', 0);
        $this->assertSame([], Redis::connection()->lrange('x7:jobs', 0, -1));
    }

    public function test_watch_url_creates_queued_project_and_pushes_job(): void
    {
        $response = $this->postJson('/api/projects', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('data.status', 'queued')
            ->assertJsonPath('data.content_mode', 'regular')
            ->assertJsonPath('data.youtube_url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

        $projectId = $response->json('data.id');
        $this->assertDatabaseHas('projects', [
            'id' => $projectId,
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'status' => 'queued',
        ]);

        $jobs = Redis::connection()->lrange('x7:jobs', 0, -1);
        $this->assertCount(1, $jobs);

        $job = json_decode($jobs[0], true);
        $this->assertSame('analyze_project', $job['type']);
        $this->assertSame($projectId, $job['project_id']);
        $this->assertSame(1, $job['attempt']);
        $this->assertSame('regular', $job['content_mode']);
    }

        public function test_gaming_content_mode_is_saved_and_sent_to_job(): void
    {
        $response = $this->postJson('/api/projects', [
            'youtube_url' => 'https://youtu.be/dQw4w9WgXcQ',
            'content_mode' => 'gaming',
        ]);

        $response->assertCreated()->assertJsonPath('data.content_mode', 'gaming');
        $this->assertDatabaseHas('projects', ['id' => $response->json('data.id'), 'content_mode' => 'gaming']);
        $this->assertSame('gaming', json_decode(Redis::connection()->lrange('x7:jobs', 0, -1)[0], true)['content_mode']);
    }

    public function test_short_youtu_be_and_live_urls_are_accepted(): void
    {
        $this->postJson('/api/projects', [
            'youtube_url' => 'https://youtu.be/dQw4w9WgXcQ',
        ])->assertStatus(201);

        $this->postJson('/api/projects', [
            'youtube_url' => 'https://www.youtube.com/live/dQw4w9WgXcQ',
        ])->assertStatus(201);

        $this->assertDatabaseCount('projects', 2);
        $this->assertCount(2, Redis::connection()->lrange('x7:jobs', 0, -1));
    }

    public function test_duration_preset_defaults_to_auto_when_omitted(): void
    {
        $response = $this->postJson('/api/projects', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        ]);

        $response->assertCreated()->assertJsonPath('data.duration_preset', 'auto');
        $this->assertDatabaseHas('projects', [
            'id' => $response->json('data.id'),
            'duration_preset' => 'auto',
        ]);
        $this->assertSame('auto', json_decode(Redis::connection()->lrange('x7:jobs', 0, -1)[0], true)['duration_preset']);
    }

    public function test_all_valid_duration_presets_are_accepted(): void
    {
        foreach (['auto', 'short', 'medium', 'long'] as $preset) {
            $response = $this->postJson('/api/projects', [
                'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                'duration_preset' => $preset,
            ]);

            $response->assertCreated()->assertJsonPath('data.duration_preset', $preset);
            $this->assertDatabaseHas('projects', [
                'id' => $response->json('data.id'),
                'duration_preset' => $preset,
            ]);
            $jobs = Redis::connection()->lrange('x7:jobs', 0, -1);
            $this->assertSame($preset, json_decode($jobs[0], true)['duration_preset']);
        }
    }

    public function test_invalid_duration_preset_returns_422(): void
    {
        $response = $this->postJson('/api/projects', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'duration_preset' => 'invalid',
        ]);

        $response->assertStatus(422);
        $this->assertDatabaseCount('projects', 0);
        $this->assertSame([], Redis::connection()->lrange('x7:jobs', 0, -1));
    }
}
