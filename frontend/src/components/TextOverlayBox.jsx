import { useEffect, useRef, useState } from 'react'
import { AlignCenter, Pencil, RotateCcw } from 'lucide-react'
import { resolveOverlayPos, toPixelAnchor } from '../lib/overlayGeometry'

const clamp = (n, min, max) => Math.min(Math.max(n, min), max)
const DEFAULT_SWATCHES = ['#FFFFFF', '#FFE600', '#00E5FF', '#FF3B5C', '#22C55E']

export default function TextOverlayBox({
  type,
  pos,
  onChangePos,
  onReset,
  fontSize,
  onChangeFontSize,
  minFontSize = 24,
  maxFontSize = 120,
  maxWidthRatio = 0.88,
  onChangeMaxWidthRatio,
  color = '#FFFFFF',
  onChangeColor,
  swatches = DEFAULT_SWATCHES,
  virtualDims,
  stageScale = 1,
  isSelected = false,
  onSelect,
  onSnapGuide,
  onEditText,
  children,
}) {
  const [editing, setEditing] = useState(false)
  const [draftText, setDraftText] = useState('')
  const actionRef = useRef(null)

  useEffect(() => {
    if (!isSelected) setEditing(false)
  }, [isSelected])

  const { px, py } = toPixelAnchor(pos, virtualDims.w, virtualDims.h)
  const boxMaxWidthPx = Math.round(clamp(Number(maxWidthRatio) || 0.88, 0.3, 0.96) * virtualDims.w)
  const invScale = stageScale > 0 ? 1 / stageScale : 1

  const startAction = (event, mode, extra = {}) => {
    event.stopPropagation()
    onSelect?.(type)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    actionRef.current = {
      mode,
      startX: event.clientX,
      startY: event.clientY,
      initialPos: resolveOverlayPos(pos),
      initialFontSize: Number(fontSize) || 64,
      initialMaxWidth: Number(maxWidthRatio) || 0.88,
      ...extra,
    }
  }

  const handlePointerMove = (event) => {
    const act = actionRef.current
    if (!act || !stageScale) return
    event.stopPropagation()
    const dx = (event.clientX - act.startX) / stageScale
    const dy = (event.clientY - act.startY) / stageScale

    if (act.mode === 'drag') {
      const raw = {
        x: act.initialPos.x + dx / virtualDims.w,
        y: act.initialPos.y + dy / virtualDims.h,
      }
      const next = resolveOverlayPos(raw)
      const xSnap = Math.abs(next.x - 0.5) <= 0.02
      const ySnap = Math.abs(next.y - 0.5) <= 0.02
      if (xSnap) next.x = 0.5
      if (ySnap) next.y = 0.5
      onChangePos?.(next)
      onSnapGuide?.({ x: xSnap, y: ySnap })
      return
    }

    if (act.mode === 'font') {
      const delta = (dx * act.signX + dy * act.signY) * 0.12
      const nextSize = clamp(Math.round(act.initialFontSize + delta), minFontSize, maxFontSize)
      onChangeFontSize?.(nextSize)
      return
    }

    if (act.mode === 'width') {
      const deltaRatio = (dx * act.signX * 2) / virtualDims.w
      const nextRatio = clamp(Math.round((act.initialMaxWidth + deltaRatio) * 100) / 100, 0.3, 0.95)
      onChangeMaxWidthRatio?.(nextRatio)
    }
  }

  const handlePointerUp = (event) => {
    if (!actionRef.current) return
    event.stopPropagation()
    actionRef.current = null
    onSnapGuide?.({ x: false, y: false })
  }

  const corners = [
    { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize', signX: -1, signY: -1 },
    { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize', signX: 1, signY: -1 },
    { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize', signX: -1, signY: 1 },
    { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize', signX: 1, signY: 1 },
  ]

  const sides = [
    { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize', signX: -1 },
    { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize', signX: 1 },
  ]

  return (
    <div
      className={`absolute z-20 flex justify-center rounded transition-colors ${
        isSelected
          ? 'border-2 border-indigo-400 bg-indigo-500/10'
          : 'border border-dashed border-white/30 hover:border-white/60'
      }`}
      onPointerDown={(e) => startAction(e, 'drag')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={(e) => {
        e.stopPropagation()
        onSelect?.(type)
      }}
      style={{
        left: `${px}px`,
        top: `${py}px`,
        width: `${boxMaxWidthPx}px`,
        maxWidth: `${boxMaxWidthPx}px`,
        transform: 'translate(-50%, -50%)',
        paddingLeft: `${Math.round(24 * (virtualDims.w / 1080))}px`,
        paddingRight: `${Math.round(24 * (virtualDims.w / 1080))}px`,
        cursor: actionRef.current?.mode === 'drag' ? 'grabbing' : 'grab',
      }}
    >
      {isSelected && (
        <>
          {corners.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-label={`Resize font ${c.id}`}
              onPointerDown={(e) => startAction(e, 'font', { signX: c.signX, signY: c.signY })}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onClick={(e) => e.stopPropagation()}
              className={`absolute h-3.5 w-3.5 rounded-full border border-slate-900 bg-white shadow ${c.cls}`}
              style={{ transform: `scale(${invScale})` }}
            />
          ))}

          {sides.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Resize width ${s.id}`}
              onPointerDown={(e) => startAction(e, 'width', { signX: s.signX })}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onClick={(e) => e.stopPropagation()}
              className={`absolute h-6 w-2.5 rounded-full border border-slate-900 bg-indigo-300 shadow ${s.cls}`}
              style={{ transform: `translateY(-50%) scale(${invScale})` }}
            />
          ))}

          <div
            className="absolute -top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900/95 px-2 py-1 text-xs text-slate-100 shadow-xl"
            style={{ transform: `translateX(-50%) scale(${invScale})`, transformOrigin: 'bottom center' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onChangeFontSize?.(clamp((Number(fontSize) || 64) - 4, minFontSize, maxFontSize))}
              className="rounded px-1.5 py-0.5 font-semibold hover:bg-slate-800"
              title="Perkecil font"
            >
              A-
            </button>
            <span className="min-w-[2.2rem] text-center font-mono text-[11px] text-slate-300">{fontSize}px</span>
            <button
              type="button"
              onClick={() => onChangeFontSize?.(clamp((Number(fontSize) || 64) + 4, minFontSize, maxFontSize))}
              className="rounded px-1.5 py-0.5 font-semibold hover:bg-slate-800"
              title="Perbesar font"
            >
              A+
            </button>

            <span className="mx-0.5 h-3.5 w-px bg-slate-700" />

            {swatches.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onChangeColor?.(hex)}
                className={`h-4 w-4 rounded-full border ${
                  String(color).toUpperCase() === hex.toUpperCase() ? 'border-white ring-1 ring-indigo-400' : 'border-slate-600'
                }`}
                style={{ backgroundColor: hex }}
                title={`Warna ${hex}`}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => onChangeColor?.(e.target.value.toUpperCase())}
              className="h-4 w-5 cursor-pointer rounded border border-slate-600 bg-transparent p-0"
              title="Pilih warna kustom"
            />

            <span className="mx-0.5 h-3.5 w-px bg-slate-700" />

            <button
              type="button"
              onClick={() => onChangePos?.({ ...resolveOverlayPos(pos), x: 0.5 })}
              className="rounded p-1 hover:bg-slate-800"
              title="Center horizontal"
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReset?.()}
              className="rounded p-1 hover:bg-slate-800"
              title="Reset posisi"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            {onEditText && (
              <button
                type="button"
                onClick={() => {
                  const res = onEditText()
                  if (typeof res === 'string') {
                    setDraftText(res)
                    setEditing(true)
                  }
                }}
                className="rounded p-1 text-indigo-300 hover:bg-slate-800"
                title="Edit teks"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </>
      )}

      {editing && onEditText ? (
        <input
          type="text"
          autoFocus
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onBlur={() => {
            onEditText(draftText)
            setEditing(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onEditText(draftText)
              setEditing(false)
            } else if (e.key === 'Escape') {
              setEditing(false)
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-full rounded bg-slate-900/90 px-2 py-1 text-center text-white outline-none ring-2 ring-indigo-400"
          style={{ fontSize: `${Math.max(18, Math.round((Number(fontSize) || 40) * 0.6))}px` }}
        />
      ) : (
        children
      )}
    </div>
  )
}
