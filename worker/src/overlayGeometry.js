function clamp(value, min, max) {
  return value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : null;
}

export function resolveOverlaySize(value, { kind = 'subtitle', fallback = kind === 'hook' ? 56 : 64 } = {}) {
  const max = kind === 'hook' ? 120 : 110;
  return Math.round(clamp(value, 24, max) ?? fallback);
}

export function resolveOverlayWidth(value, fallback = 0.86) {
  return value === null || value === undefined || value === '' ? fallback : clamp(value, 0.30, 0.95) ?? fallback;
}

export function wrapOverlayText(input, { maxWidth = 0.86, fontSize = 64, playResX = 1080 } = {}) {
  const text = String(input ?? '').trim();
  if (!text) return '';
  const width = resolveOverlayWidth(maxWidth);
  const charsPerLine = Math.max(1, Math.floor((Number(playResX) * width) / (resolveOverlaySize(fontSize) * 0.56)));
  const tokens = text.replace(/\\N/g, ' ').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  let visible = 0;
  for (const token of tokens) {
    const plain = token.replace(/\{[^}]*\}/g, '');
    const next = line ? `${line} ${token}` : token;
    const nextVisible = visible + (line ? 1 : 0) + plain.length;
    if (line && nextVisible > charsPerLine) {
      lines.push(line);
      line = token;
      visible = plain.length;
    } else {
      line = next;
      visible = nextVisible;
    }
  }
  if (line) lines.push(line);
  return lines.join('\\N');
}

export function resolveOverlayPos(pos, fallbackPos = { x: 0.5, y: 0.82 }) {
  const source = pos && typeof pos === 'object' ? pos : fallbackPos;
  const fallback = fallbackPos && typeof fallbackPos === 'object' ? fallbackPos : { x: 0.5, y: 0.82 };
  return {
    x: clamp(source.x, 0.05, 0.95) ?? clamp(fallback.x, 0.05, 0.95) ?? 0.5,
    y: clamp(source.y, 0.05, 0.95) ?? clamp(fallback.y, 0.05, 0.95) ?? 0.82,
  };
}

export function defaultSubtitlePos(position = 'bottom') {
  if (position === 'top') return { x: 0.5, y: 0.18 };
  if (position === 'middle' || position === 'center') return { x: 0.5, y: 0.5 };
  return { x: 0.5, y: 0.82 };
}

export function defaultHookPos() { return { x: 0.5, y: 0.14 }; }

export function toPixelAnchor(pos, targetW, targetH) {
  const resolved = resolveOverlayPos(pos);
  return { px: Math.round(resolved.x * targetW), py: Math.round(resolved.y * targetH) };
}
