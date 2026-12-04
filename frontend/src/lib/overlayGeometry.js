const clamp = (n, min, max) => Math.min(Math.max(n, min), max)

export function resolveOverlayPos(pos, fallbackPos = { x: 0.5, y: 0.82 }) {
  const fx = Number.isFinite(Number(fallbackPos?.x)) ? clamp(Number(fallbackPos.x), 0.05, 0.95) : 0.5
  const fy = Number.isFinite(Number(fallbackPos?.y)) ? clamp(Number(fallbackPos.y), 0.05, 0.95) : 0.82
  if (!pos || typeof pos !== 'object') return { x: fx, y: fy }
  const x = Number(pos.x)
  const y = Number(pos.y)
  return {
    x: Number.isFinite(x) ? clamp(x, 0.05, 0.95) : fx,
    y: Number.isFinite(y) ? clamp(y, 0.05, 0.95) : fy,
  }
}

export function defaultSubtitlePos(position = 'bottom') {
  if (position === 'top') return { x: 0.5, y: 0.18 }
  if (position === 'middle' || position === 'center') return { x: 0.5, y: 0.5 }
  return { x: 0.5, y: 0.82 }
}

export function defaultHookPos() {
  return { x: 0.5, y: 0.14 }
}

export function toPixelAnchor(pos, targetW, targetH) {
  const { x, y } = resolveOverlayPos(pos)
  return {
    px: Math.round(x * (Number(targetW) || 0)),
    py: Math.round(y * (Number(targetH) || 0)),
  }
}
