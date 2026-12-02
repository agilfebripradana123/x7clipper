import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import {
  ROOT_DIR,
  STORAGE_ROOT,
  STORAGE_TMP,
  STORAGE_RAW_CLIPS,
  STORAGE_EXPORTS,
  STORAGE_FONTS,
  resolveStoragePath,
} from '../src/env.js';

const DOUBLE_DRIVE_RE = /[A-Za-z]:[\\/][A-Za-z]:/;

test('konstanta path storage tidak memiliki duplikasi drive Windows dan mkdirSync sukses', () => {
  for (const p of [ROOT_DIR, STORAGE_ROOT, STORAGE_TMP, STORAGE_RAW_CLIPS, STORAGE_EXPORTS, STORAGE_FONTS]) {
    assert.ok(!DOUBLE_DRIVE_RE.test(p), `Path bermasalah: ${p}`);
  }
  mkdirSync(STORAGE_TMP, { recursive: true });
});

test('resolveStoragePath membersihkan leading slash sebelum drive Windows', () => {
  const resolved = resolveStoragePath('/D:/PORTO/web/x7clipper/storage/tmp');
  assert.ok(!DOUBLE_DRIVE_RE.test(resolved), `Path bermasalah: ${resolved}`);
  assert.ok(!resolved.startsWith('/D:'));
});
