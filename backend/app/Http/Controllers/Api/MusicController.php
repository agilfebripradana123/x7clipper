<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class MusicController extends Controller
{
    private function directory(): string
    {
        return dirname(base_path()).DIRECTORY_SEPARATOR.'storage'.DIRECTORY_SEPARATOR.'music';
    }

    public function index(): JsonResponse
    {
        $files = [];
        foreach (glob($this->directory().DIRECTORY_SEPARATOR.'*') ?: [] as $path) {
            if (is_file($path) && preg_match('/\.(mp3|wav|m4a|aac|ogg)$/i', $path)) {
                $files[] = basename($path);
            }
        }
        sort($files, SORT_NATURAL | SORT_FLAG_CASE);

        return response()->json(['data' => $files]);
    }

    public function show(string $filename): BinaryFileResponse
    {
        if ($filename !== basename($filename) || !preg_match('/\A[a-zA-Z0-9._-]+\.(mp3|wav|m4a|aac|ogg)\z/i', $filename)) {
            abort(404, 'Music file not found.');
        }

        $path = $this->directory().DIRECTORY_SEPARATOR.$filename;
        if (!is_file($path)) {
            abort(404, 'Music file not found.');
        }

        return response()->file($path, ['Content-Type' => mime_content_type($path) ?: 'application/octet-stream']);
    }
}
