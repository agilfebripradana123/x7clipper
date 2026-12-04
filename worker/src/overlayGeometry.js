function clamp(value) {
  return Number.isFinite(Number(value)) ? Math.min(0.95, Math.max(0.05, Number(value))) : null;
}

export function resolveOverlayPos(pos, fallbackPos = { x: 0.5, y: 0.82 }) {
  const source = pos && typeof pos === 'object' ? pos : fallbackPos;
  const fallback = fallbackPos && typeof fallbackPos === 'object' ? fallbackPos : { x: 0.5, y: 0.82 };
  return { x: clamp(source.x) ?? clamp(fallback.x) ?? 0.5, y: clamp(source.y) ?? clamp(fallback.y) ?? 0.82 };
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
