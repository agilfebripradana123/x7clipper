<?php

use App\Http\Controllers\Api\ClipController;
use App\Http\Controllers\Api\MusicController;
use App\Http\Controllers\Api\ProjectController;
use App\Http\Controllers\Api\RenderJobController;
use Illuminate\Support\Facades\Route;

Route::get('/music', [MusicController::class, 'index']);
Route::get('/music/{filename}', [MusicController::class, 'show'])->where('filename', '[^/]+');
Route::get('/projects', [ProjectController::class, 'index']);
Route::post('/projects', [ProjectController::class, 'store']);
Route::post('/projects/upload', [ProjectController::class, 'upload']);
Route::get('/projects/{project}', [ProjectController::class, 'show']);
Route::delete('/projects/{project}', [ProjectController::class, 'destroy']);
Route::patch('/clips/{clip}/config', [ClipController::class, 'updateConfig'])->withoutMiddleware('throttle');
Route::post('/clips/{clip}/prepare', [ClipController::class, 'prepare']);
Route::post('/clips/{clip}/caption', [ClipController::class, 'generateCaption']);
Route::get('/clips/{clip}/video', [ClipController::class, 'video']);
Route::post('/clips/{clip}/render', [RenderJobController::class, 'store']);
Route::get('/render-jobs/{renderJob}', [RenderJobController::class, 'show']);
Route::get('/render-jobs/{renderJob}/download', [RenderJobController::class, 'download']);
