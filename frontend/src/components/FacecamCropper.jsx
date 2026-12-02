import { useEffect, useRef, useState } from 'react'

const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const round4 = (v) => Math.round(v * 10000) / 10000
const MIN_SIZE = 0.04

const ASPECT_MAP = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '1:1': 1,
}

const HANDLES = [
  { id: 'nw', pos: '-top-1.5 -left-1.5', cursor: 'nwse-resize' },
  { id: 'ne', pos: '-top-1.5 -right-1.5', cursor: 'nesw-resize' },
  { id: 'sw', pos: '-bottom-1.5 -left-1.5', cursor: 'nesw-resize' },
  { id: 'se', pos: '-bottom-1.5 -right-1.5', cursor: 'nwse-resize' },
  { id: 'n', pos: '-top-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { id: 's', pos: '-bottom-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { id: 'w', pos: 'top-1/2 -left-1.5 -translate-y-1/2', cursor: 'ew-resize' },
  { id: 'e', pos: 'top-1/2 -right-1.5 -translate-y-1/2', cursor: 'ew-resize' },
]

export default function FacecamCropper({
  videoRef,
  videoSize,
  box,
  onChange,
  aspectLock = 'free',
  className = '',
  onPointerEnd,
}) {
  const containerRef = useRef(null)
  const canvasRef = useRef(null)
  const dragRef = useRef(null)
  const [isDrawingNew, setIsDrawingNew] = useState(false)

  const frameAspect = videoSize?.w && videoSize?.h ? videoSize.w / videoSize.h : 16 / 9
  const targetAspect = ASPECT_MAP[aspectLock] || null
  const normRatio = targetAspect ? targetAspect / frameAspect : null

  useEffect(() => {
    const draw = () => {
      const v = videoRef?.current
      const c = canvasRef.current
      if (!v || !c || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.drawImage(v, 0, 0, c.width, c.height)
    }

    draw()
    const v = videoRef?.current
    if (!v) return
    let rafId = 0
    const loop = () => {
      draw()
      if (!v.paused && !v.ended) {
        rafId = requestAnimationFrame(loop)
      }
    }
    const onPlay = () => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(loop)
    }
    v.addEventListener('seeked', draw)
    v.addEventListener('loadeddata', draw)
    v.addEventListener('play', onPlay)
    if (!v.paused && !v.ended) onPlay()

    return () => {
      cancelAnimationFrame(rafId)
      v.removeEventListener('seeked', draw)
      v.removeEventListener('loadeddata', draw)
      v.removeEventListener('play', onPlay)
    }
  }, [videoRef, videoSize])

  const getNormPoint = (clientX, clientY) => {
    const el = containerRef.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return {
      nx: clamp((clientX - r.left) / r.width, 0, 1),
      ny: clamp((clientY - r.top) / r.height, 0, 1),
    }
  }

  const startDrag = (mode) => (e) => {
    e.stopPropagation()
    const pt = getNormPoint(e.clientX, e.clientY)
    if (!pt) return
    if (mode === 'draw') setIsDrawingNew(true)
    dragRef.current = {
      mode,
      startX: pt.nx,
      startY: pt.ny,
      origin: { ...box },
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e) => {
    const d = dragRef.current
    if (!d) return
    const pt = getNormPoint(e.clientX, e.clientY)
    if (!pt) return

    const o = d.origin
    let { x, y, w, h } = o

    if (d.mode === 'move') {
      x = clamp(round4(o.x + (pt.nx - d.startX)), 0, round4(1 - o.w))
      y = clamp(round4(o.y + (pt.ny - d.startY)), 0, round4(1 - o.h))
    } else if (d.mode === 'draw') {
      const dx = pt.nx - d.startX
      const dy = pt.ny - d.startY
      const sx = dx >= 0 ? d.startX : pt.nx
      const sy = dy >= 0 ? d.startY : pt.ny
      let rawW = Math.max(MIN_SIZE, Math.abs(dx))
      let rawH = Math.max(MIN_SIZE, Math.abs(dy))
      if (normRatio) {
        rawH = rawW / normRatio
        if (sy + rawH > 1) {
          rawH = 1 - sy
          rawW = rawH * normRatio
        }
      }
      w = round4(clamp(rawW, MIN_SIZE, 1 - sx))
      h = round4(clamp(rawH, MIN_SIZE, 1 - sy))
      x = round4(clamp(dx >= 0 ? d.startX : d.startX - w, 0, 1 - w))
      y = round4(clamp(dy >= 0 ? d.startY : d.startY - h, 0, 1 - h))
    } else {
      const right = o.x + o.w
      const bottom = o.y + o.h
      const hasN = d.mode.includes('n')
      const hasS = d.mode.includes('s')
      const hasW = d.mode.includes('w')
      const hasE = d.mode.includes('e')

      if (hasE) w = clamp(round4(pt.nx - o.x), MIN_SIZE, round4(1 - o.x))
      if (hasS) h = clamp(round4(pt.ny - o.y), MIN_SIZE, round4(1 - o.y))
      if (hasW) {
        x = clamp(round4(pt.nx), 0, round4(right - MIN_SIZE))
        w = round4(right - x)
      }
      if (hasN) {
        y = clamp(round4(pt.ny), 0, round4(bottom - MIN_SIZE))
        h = round4(bottom - y)
      }

      if (normRatio) {
        if (hasN || hasS) {
          if (!hasW && !hasE) {
            w = clamp(round4(h * normRatio), MIN_SIZE, round4(1 - o.x))
            h = round4(w / normRatio)
          } else {
            const maxW = hasW ? right : 1 - o.x
            const maxH = hasN ? bottom : 1 - o.y
            w = clamp(round4(Math.min(w, h * normRatio, maxW, maxH * normRatio)), MIN_SIZE, maxW)
            h = round4(w / normRatio)
            if (hasW) x = round4(right - w)
            if (hasN) y = round4(bottom - h)
          }
        } else if (hasW || hasE) {
          h = clamp(round4(w / normRatio), MIN_SIZE, round4(1 - o.y))
          w = round4(h * normRatio)
          if (hasW) x = round4(right - w)
        }
      }
    }

    onChange?.({ x, y, w, h })
  }

  const handlePointerUp = (e) => {
    if (!dragRef.current) return
    dragRef.current = null
    setIsDrawingNew(false)
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    } catch {
      /* ignore */
    }
    onPointerEnd?.()
  }

  return (
    <div
      ref={containerRef}
      onPointerDown={startDrag('draw')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`relative aspect-video w-full overflow-hidden rounded-lg border border-zinc-700 bg-zinc-950 select-none touch-none ${
        isDrawingNew ? 'cursor-crosshair' : 'cursor-crosshair'
      } ${className}`}
    >
      <canvas ref={canvasRef} width={640} height={360} className="h-full w-full object-cover pointer-events-none" />

      {/* Semi-transparent dark overlay outside selection */}
      <div
        className="pointer-events-none absolute border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]"
        style={{
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.w * 100}%`,
          height: `${box.h * 100}%`,
        }}
      >
        {/* Rule-of-thirds grid */}
        <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
          <div className="border-r border-b border-white/25" />
          <div className="border-r border-b border-white/25" />
          <div className="border-b border-white/25" />
          <div className="border-r border-b border-white/25" />
          <div className="border-r border-b border-white/25" />
          <div className="border-b border-white/25" />
          <div className="border-r border-white/25" />
          <div className="border-r border-white/25" />
          <div />
        </div>
      </div>

      {/* Interactive box + 8 handles */}
      <div
        onPointerDown={startDrag('move')}
        style={{
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.w * 100}%`,
          height: `${box.h * 100}%`,
        }}
        className="absolute cursor-move"
      >
        <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/65 px-1 font-mono text-[9px] font-bold text-emerald-300">
          FACECAM
        </span>
        {HANDLES.map((h) => (
          <span
            key={h.id}
            onPointerDown={startDrag(h.id)}
            style={{ cursor: h.cursor }}
            className={`absolute h-3 w-3 rounded-sm border border-zinc-950 bg-emerald-400 shadow ${h.pos}`}
          />
        ))}
      </div>
    </div>
  )
}
