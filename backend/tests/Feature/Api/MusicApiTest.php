<?php

namespace Tests\Feature\Api;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class MusicApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_catalog_lists_only_allowed_music_files(): void
    {
        $dir = dirname(base_path()).DIRECTORY_SEPARATOR.'storage'.DIRECTORY_SEPARATOR.'music';
        file_put_contents($dir.DIRECTORY_SEPARATOR.'test-track.mp3', 'audio');
        file_put_contents($dir.DIRECTORY_SEPARATOR.'ignore.txt', 'no');

        try {
            $this->getJson('/api/music')->assertOk()->assertJsonPath('data.0', 'test-track.mp3');
        } finally {
            @unlink($dir.DIRECTORY_SEPARATOR.'test-track.mp3');
            @unlink($dir.DIRECTORY_SEPARATOR.'ignore.txt');
        }
    }

    public function test_music_file_requires_existing_safe_basename(): void
    {
        $this->get('/api/music/../../.env')->assertNotFound();
        $this->get('/api/music/missing.mp3')->assertNotFound();
    }
}
