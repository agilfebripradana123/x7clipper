import { readFile } from 'node:fs/promises';
import { resolve, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function normalizeWinPath(p) {
  return String(p || '').replace(/^\/([A-Za-z]:)/, '$1');
}

export function resolveStoragePath(target, baseDir = ROOT_DIR) {
  const cleaned = normalizeWinPath(target);
  return isAbsolute(cleaned) ? resolve(cleaned) : resolve(baseDir, cleaned);
}

export const STORAGE_ROOT = process.env.STORAGE_DIR
  ? resolveStoragePath(process.env.STORAGE_DIR, ROOT_DIR)
  : resolve(ROOT_DIR, 'storage');
export const STORAGE_TMP = resolve(STORAGE_ROOT, 'tmp');
export const STORAGE_RAW_CLIPS = resolve(STORAGE_ROOT, 'raw-clips');
export const STORAGE_EXPORTS = resolve(STORAGE_ROOT, 'exports');
export const STORAGE_FONTS = resolve(STORAGE_ROOT, 'fonts');

const projectRoot = ROOT_DIR;

/** Load .env sederhana (tanpa dependency dotenv). Tidak menimpa env yang sudah ada. */
export async function loadEnv(envPath = resolve(projectRoot, '.env')) {
  try {
    const text = await readFile(envPath, 'utf-8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
    if (!process.env.NINEROUTER_VISION_MODEL && process.env.NINEROUTER_MODEL) {
      process.env.NINEROUTER_VISION_MODEL = process.env.NINEROUTER_MODEL;
    }
  } catch {
    /* .env opsional jika env sudah diset di shell */
  }
  if (!process.env.NINEROUTER_VISION_MODEL && process.env.NINEROUTER_MODEL) {
    process.env.NINEROUTER_VISION_MODEL = process.env.NINEROUTER_MODEL;
  }
}
