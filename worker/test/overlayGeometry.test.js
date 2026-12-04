import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveOverlayPos,
  defaultSubtitlePos,
  defaultHookPos,
  toPixelAnchor,
  resolveOverlaySize,
  resolveOverlayWidth,
  wrapOverlayText,
} from '../src/overlayGeometry.js';

test('resolveOverlayPos clamp ke [0.05, 0.95] dan aman untuk null/NaN', () => {
  assert.deepEqual(resolveOverlayPos({ x: -0.5, y: 1.4 }), { x: 0.05, y: 0.95 });
  assert.deepEqual(resolveOverlayPos(null, { x: 0.4, y: 0.7 }), { x: 0.4, y: 0.7 });
  assert.deepEqual(resolveOverlayPos({ x: 'abc', y: Number.NaN }, { x: 0.5, y: 0.82 }), { x: 0.5, y: 0.82 });
});

test('defaultSubtitlePos & defaultHookPos mengembalikan anchor standar', () => {
  assert.deepEqual(defaultSubtitlePos('top'), { x: 0.5, y: 0.18 });
  assert.deepEqual(defaultSubtitlePos('middle'), { x: 0.5, y: 0.5 });
  assert.deepEqual(defaultSubtitlePos('bottom'), { x: 0.5, y: 0.82 });
  assert.deepEqual(defaultHookPos(), { x: 0.5, y: 0.14 });
});

test('toPixelAnchor menghitung piksel presisi untuk 9:16, 1:1, dan 16:9', () => {
  assert.deepEqual(toPixelAnchor({ x: 0.3, y: 0.65 }, 1080, 1920), { px: 324, py: 1248 });
  assert.deepEqual(toPixelAnchor({ x: 0.5, y: 0.5 }, 1080, 1080), { px: 540, py: 540 });
  assert.deepEqual(toPixelAnchor({ x: 0.65, y: 0.25 }, 1920, 1080), { px: 1248, py: 270 });
});

test('resolveOverlaySize clamp subtitle 24..110 dan hook 24..120', () => {
  assert.equal(resolveOverlaySize(10, { kind: 'subtitle' }), 24);
  assert.equal(resolveOverlaySize(150, { kind: 'subtitle' }), 110);
  assert.equal(resolveOverlaySize(150, { kind: 'hook' }), 120);
  assert.equal(resolveOverlaySize('invalid', { kind: 'hook' }), 56);
});

test('resolveOverlayWidth clamp ke [0.30, 0.95]', () => {
  assert.equal(resolveOverlayWidth(0.1), 0.30);
  assert.equal(resolveOverlayWidth(1.2), 0.95);
  assert.equal(resolveOverlayWidth(0.55), 0.55);
  assert.equal(resolveOverlayWidth(null), 0.86);
});

test('wrapOverlayText deterministik dan karaoke-safe tanpa memecah tag ASS', () => {
  const wrapped = wrapOverlayText('{\\k20}HALO {\\k25}DUNIA {\\k30}YANG {\\k35}LUAR {\\k40}BIASA', {
    maxWidth: 0.35,
    fontSize: 64,
    playResX: 1080,
  });
  assert.ok(wrapped.includes('\\N'));
  assert.ok(!wrapped.includes('{\\k20\\N'));
  assert.ok(wrapped.includes('{\\k20}HALO'));
});
