import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Maximize2,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { getBgmCatalog, getProject, getRenderJob, patchClipConfig, prepareClip, renderClip, regenerateCaption } from '../api'
import FacecamCropper from './FacecamCropper'
import TextOverlayBox from './TextOverlayBox'
import { defaultHookPos, defaultSubtitlePos, resolveOverlayPos, toPixelAnchor } from '../lib/overlayGeometry'

const overlayPercent = (pos) => `${Math.round(pos * 100)}%`
const parseOverlayPercent = (value, fallback) => {
  const n = Number(value)
  return Number.isFinite(n) ? clamp(n / 100, 0.05, 0.95) : fallback
}

function OverlayPositionInputs({ label, pos, onChange, onReset, resetLabel }) {
  return <div className="mt-2 space-y-1.5">
    <span className="block font-mono text-[10px] uppercase text-zinc-500">{label}</span>
    <div className="flex items-center gap-1.5">
      <label className="flex-1 text-[10px] text-zinc-500">X%
        <input type="number" min="5" max="95" value={Math.round(pos.x * 100)} onChange={(e) => onChange({ ...pos, x: parseOverlayPercent(e.target.value, pos.x) })} className="mt-1 w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200" />
      </label>
      <label className="flex-1 text-[10px] text-zinc-500">Y%
        <input type="number" min="5" max="95" value={Math.round(pos.y * 100)} onChange={(e) => onChange({ ...pos, y: parseOverlayPercent(e.target.value, pos.y) })} className="mt-1 w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200" />
      </label>
      <button type="button" onClick={onReset} className="mt-4 rounded border border-zinc-800 px-2 py-1 text-[10px] text-zinc-400 hover:border-accent">{resetLabel}</button>
    </div>
  </div>
}

const overlayTextStyle = (fontFamily, size, scale) => ({ fontFamily, fontWeight: 900, fontSize: `${size}px`, textAlign: 'center', lineHeight: 1.15, maxWidth: '100%', wordBreak: 'break-word', paintOrder: 'stroke fill', WebkitTextStroke: `${Math.round(4 * scale)}px #000000`, textShadow: '0 0 4px #000, 2px 2px 4px rgba(0,0,0,0.85)' })

const FONT_OPTIONS = [
  { key: 'montserrat', label: 'Montserrat', family: "'Montserrat ExtraBold', 'Montserrat', sans-serif" },
  { key: 'poppins', label: 'Poppins', family: "'Poppins Black', 'Poppins', sans-serif" },
  { key: 'anton', label: 'Anton', family: "'Anton', sans-serif" },
  { key: 'bebas', label: 'Bebas Neue', family: "'Bebas Neue', sans-serif" },
  { key: 'oswald', label: 'Oswald', family: "'Oswald', sans-serif" },
  { key: 'jakarta', label: 'Jakarta Sans', family: "'Plus Jakarta Sans ExtraBold', 'Plus Jakarta Sans', sans-serif" },
]

function getFontFamily(fontKey, fallback = "'Montserrat ExtraBold', sans-serif") {
  const found = FONT_OPTIONS.find((f) => f.key === fontKey)
  return found ? found.family : fallback
}

export function splitViralSubtitlesPreview(subtitles, { maxWordsPerLine = 3 } = {}) {
  if (!Array.isArray(subtitles)) return []
  const maxWords = Math.max(1, Math.min(6, Number(maxWordsPerLine) || 3))
  const result = []

  for (const item of subtitles) {
    const rawText = String(item.text ?? '').trim()
    const duration = item.end - item.start

    if (!rawText || duration <= 0) continue

    const words = rawText.split(/\s+/).filter(Boolean)
    if (words.length <= maxWords) {
      result.push({
        start: round3(item.start),
        end: round3(item.end),
        text: rawText,
      })
      continue
    }

    const chunks = []
    for (let i = 0; i < words.length; i += maxWords) {
      chunks.push(words.slice(i, i + maxWords).join(' '))
    }

    const totalChars = chunks.reduce((acc, c) => acc + c.length, 0)
    let currentStart = item.start

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]
      const isLast = i === chunks.length - 1
      const chunkDur = isLast
        ? item.end - currentStart
        : duration * (chunk.length / totalChars)

      const chunkEnd = isLast ? item.end : round3(currentStart + chunkDur)

      result.push({
        start: round3(currentStart),
        end: round3(chunkEnd),
        text: chunk,
      })

      currentStart = chunkEnd
    }
  }

  return result
}

const round1 = (n) => Math.round(n * 10) / 10
const round2 = (n) => Math.round(n * 100) / 100
const round3 = (n) => Math.round(n * 1000) / 1000
const clamp = (n, min, max) => Math.min(Math.max(n, min), max)

function formatTime(t) {
  const tenths = Math.round(Math.max(0, t) * 10)
  const m = Math.floor(tenths / 600)
  const rest = tenths - m * 600
  const s = Math.floor(rest / 10)
  const d = rest % 10
  return `${m}:${String(s).padStart(2, '0')}.${d}`
}

let rowSeq = 0
const nextRowId = () => ++rowSeq
const secStr = (n) => {
  const v = Number(n)
  return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '0'
}
const HEX = /^#[0-9a-fA-F]{6}$/

function validateRows(rows, duration) {
  const errors = {}
  for (const r of rows) {
    const text = String(r.text ?? '').trim()
    // Baris dengan teks kosong tidak dianggap error fatal (akan difilter saat save)
    if (!text) continue

    const s = Number(r.start)
    const e = Number(r.end)
    if (!Number.isFinite(s) || s < 0) errors[r.id] = 'Waktu awal tidak valid.'
    else if (!Number.isFinite(e) || e < s) errors[r.id] = 'Waktu akhir harus lebih besar atau sama dengan awal.'
    else if (e > duration + 6.0) errors[r.id] = 'Waktu akhir melebihi durasi klip.'
  }
  return errors
}

const BTN =
  'inline-flex h-8 items-center justify-center rounded-md px-3 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40'
const BTN_PRIMARY = `${BTN} bg-accent text-void hover:bg-accent-2 font-bold`
const BTN_GHOST = `${BTN} border border-line text-ink hover:border-line-2 hover:bg-panel-2`

const DEFAULT_GAMING = {
  split_ratio: 0.35,
  facecam_position: 'top',
  facecam_fit: 'cover',
  facecam_focus: { x: 0.5, y: 0.5, zoom: 1.0 },
  facecam_box: { x: 0.02, y: 0.65, w: 0.22, h: 0.30 },
  gameplay_focus: { x: 0.5, y: 0.5, zoom: 1.15 },
  divider_color: '#FFE600',
  divider_height: 4,
}

function sanitizeGaming(raw) {
  const g = raw && typeof raw === 'object' ? raw : {}
  const box = g.facecam_box && typeof g.facecam_box === 'object' ? g.facecam_box : {}
  const focus = g.gameplay_focus && typeof g.gameplay_focus === 'object' ? g.gameplay_focus : {}
  const camFocus = g.facecam_focus && typeof g.facecam_focus === 'object' ? g.facecam_focus : {}
  const legacyDiv = g.divider && typeof g.divider === 'object' ? g.divider : {}
  const n = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback
  const round4 = (value) => Math.round(value * 10000) / 10000
  const w = clamp(round4(n(box.w, DEFAULT_GAMING.facecam_box.w)), 0.04, 1)
  const h = clamp(round4(n(box.h, DEFAULT_GAMING.facecam_box.h)), 0.04, 1)
  const dividerColor = g.divider_color ?? legacyDiv.color
  const CAM_POS = new Set(['top', 'bottom', 'left', 'right'])
  return {
    split_ratio: round4(clamp(n(g.split_ratio ?? g.facecam_ratio, DEFAULT_GAMING.split_ratio), 0.15, 0.70)),
    facecam_position: CAM_POS.has(g.facecam_position) ? g.facecam_position : 'top',
    facecam_fit: g.facecam_fit === 'contain' ? 'contain' : 'cover',
    facecam_focus: {
      x: round4(clamp(n(camFocus.x, DEFAULT_GAMING.facecam_focus.x), 0, 1)),
      y: round4(clamp(n(camFocus.y, DEFAULT_GAMING.facecam_focus.y), 0, 1)),
      zoom: round4(clamp(n(camFocus.zoom, DEFAULT_GAMING.facecam_focus.zoom), 1.0, 2.5)),
    },
    facecam_box: {
      w, h,
      x: round4(clamp(n(box.x, DEFAULT_GAMING.facecam_box.x), 0, 1 - w)),
      y: round4(clamp(n(box.y, DEFAULT_GAMING.facecam_box.y), 0, 1 - h)),
    },
    gameplay_focus: {
      x: round4(clamp(n(focus.x, DEFAULT_GAMING.gameplay_focus.x), 0, 1)),
      y: round4(clamp(n(focus.y, DEFAULT_GAMING.gameplay_focus.y), 0, 1)),
      zoom: round4(clamp(n(focus.zoom ?? g.gameplay_zoom, DEFAULT_GAMING.gameplay_focus.zoom), 1.0, 2.5)),
    },
    divider_color: HEX.test(dividerColor) ? dividerColor.toUpperCase() : DEFAULT_GAMING.divider_color,
    divider_height: clamp(Math.round(n(g.divider_height ?? legacyDiv.thickness, DEFAULT_GAMING.divider_height)), 0, 12),
  }
}

function gamingWithDefaults(raw) {
  return sanitizeGaming({ ...DEFAULT_GAMING, ...(raw || {}), facecam_box: { ...DEFAULT_GAMING.facecam_box, ...(raw?.facecam_box || {}) }, facecam_focus: { ...DEFAULT_GAMING.facecam_focus, ...(raw?.facecam_focus || {}) }, gameplay_focus: { ...DEFAULT_GAMING.gameplay_focus, ...(raw?.gameplay_focus || {}) } })
}

const normalizeGaming = gamingWithDefaults

export default function Editor({ clip, onBack }) {
  const duration = useMemo(() => {
    const raw = Number(clip.end_sec) - Number(clip.start_sec)
    return Number.isFinite(raw) && raw > 0 ? round3(raw) : 1
  }, [clip.start_sec, clip.end_sec])

  // Active Right Tab: 'style' | 'subtitle' | 'export'
  const [activeTab, setActiveTab] = useState('style')

  // Timeline Segments (Cuts): [{ id, start, end, active: true|false }]
  const [cuts, setCuts] = useState(() => {
    const c = clip.edit_config_json?.cuts
    if (Array.isArray(c) && c.length > 0) {
      return c
        .map((cut) => ({
          id: nextRowId(),
          start: clamp(round3(Number(cut.start ?? 0)), 0, duration - 0.1),
          end: clamp(round3(Number(cut.end ?? duration)), 0.1, duration),
          active: cut.active !== false,
        }))
        .filter((cut) => cut.end > cut.start)
    }
    return [{ id: nextRowId(), start: 0, end: duration, active: true }]
  })

  // Selected Segment ID
  const [selectedCutId, setSelectedCutId] = useState(null)

  // History for Undo
  const [history, setHistory] = useState([])

  const pushHistory = (newCuts) => {
    setHistory((prev) => [...prev.slice(-15), cuts])
    setCuts(newCuts)
    setSaveState('idle')
  }

  const handleUndo = () => {
    if (history.length === 0) return
    const prev = history[history.length - 1]
    setHistory((h) => h.slice(0, -1))
    setCuts(prev)
    setSaveState('idle')
  }

  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [videoError, setVideoError] = useState(false)
  const [saveState, setSaveState] = useState('idle')
  const [saveError, setSaveError] = useState(null)

  // Aspect Ratio: 9:16 | 1:1 | 3:4 | 16:9
  const [aspectRatio, setAspectRatio] = useState(() => {
    const ar = clip.edit_config_json?.aspect_ratio
    return ['9:16', '1:1', '3:4', '16:9'].includes(ar) ? ar : '9:16'
  })

  // Dimensi virtual canvas 1:1 identik dengan FFmpeg PlayRes
  const virtualDims = useMemo(() => {
    switch (aspectRatio) {
      case '1:1':
        return { w: 1080, h: 1080 }
      case '3:4':
        return { w: 1080, h: 1440 }
      case '16:9':
        return { w: 1920, h: 1080 }
      case '9:16':
      default:
        return { w: 1080, h: 1920 }
    }
  }, [aspectRatio])

  const [cropX, setCropX] = useState(() => {
    const c = clip.edit_config_json?.crop_x
    return typeof c === 'number' ? clamp(round3(c), 0, 1) : 0.5
  })

  const [layoutMode, setLayoutMode] = useState(() => {
    const lm = clip.edit_config_json?.layout_mode
    if (lm === 'gaming_split') return 'gaming_split'
    return lm === 'blur' || lm === 'blur_bg' ? 'blur_bg' : 'full_crop'
  })

  const [gaming, setGaming] = useState(() => gamingWithDefaults(clip.edit_config_json?.gaming))
  const [facecamAspectLock, setFacecamAspectLock] = useState('free')
  const [showFacecamModal, setShowFacecamModal] = useState(false)

  const [hookBanner, setHookBanner] = useState(() => {
    const h = clip.edit_config_json?.hook_banner || {}
    return {
      enabled: typeof h.enabled === 'boolean' ? h.enabled : true,
      text: typeof h.text === 'string' ? h.text : (clip.title || '').toUpperCase(),
    }
  })

  const [hookFont, setHookFont] = useState(
    clip.edit_config_json?.hook_font || 'anton',
  )
  const [subtitleFont, setSubtitleFont] = useState(
    clip.edit_config_json?.subtitle_font || 'montserrat',
  )

  const [caption, setCaption] = useState(clip.suggested_caption || '')
  const [captionCopied, setCaptionCopied] = useState(false)
  const [regeneratingCaption, setRegeneratingCaption] = useState(false)
  const [captionError, setCaptionError] = useState(null)
  const [bgmCatalog, setBgmCatalog] = useState([])
  const [bgm, setBgm] = useState(() => clip.edit_config_json?.bgm || { id: '', volume: 0.35 })
  const bgmRef = useRef(null)

  useEffect(() => {
    getBgmCatalog().then(setBgmCatalog).catch(() => setBgmCatalog([]))
  }, [])

  useEffect(() => {
    const audio = bgmRef.current
    if (!audio) return
    audio.volume = clamp(Number(bgm.volume) || 0, 0, 1)
    if (bgm.id && playing) audio.play().catch(() => {})
    else audio.pause()
  }, [bgm.id, bgm.volume, playing])

  useEffect(() => {
    const audio = bgmRef.current
    const video = videoRef.current
    if (!audio || !video) return
    const sync = () => { audio.currentTime = video.currentTime }
    sync()
    video.addEventListener('seeking', sync)
    return () => video.removeEventListener('seeking', sync)
  }, [bgm.id, ready])

  const handleRegenerateCaption = async () => {
    if (regeneratingCaption) return
    setRegeneratingCaption(true)
    setCaptionError(null)
    try {
      const data = await regenerateCaption(currentClip.id)
      if (data?.suggested_caption) {
        setCaption(data.suggested_caption)
        setCurrentClip((prev) => ({ ...prev, suggested_caption: data.suggested_caption }))
        setSaveState('saved')
      }
    } catch (err) {
      setCaptionError(err?.body?.message || err?.message || 'Gagal terhubung ke 9router.')
    } finally {
      setRegeneratingCaption(false)
    }
  }

  const handleCopyCaption = async () => {
    if (!caption) return
    try {
      await navigator.clipboard.writeText(caption)
      setCaptionCopied(true)
      setTimeout(() => setCaptionCopied(false), 2000)
    } catch {
      alert('Gagal menyalin caption.')
    }
  }

  const [subtitleFontSize, setSubtitleFontSize] = useState(() => {
    const fs = clip.edit_config_json?.subtitle_font_size ?? clip.edit_config_json?.subtitle?.font_size
    return typeof fs === 'number' ? clamp(Math.round(fs), 32, 96) : 64
  })

  const [subtitle, setSubtitle] = useState(() => {
    const s = clip.edit_config_json?.subtitle || {}
    const cfgPos = clip.edit_config_json?.subtitle_position
    const validPos = ['top', 'middle', 'bottom', 'seam']
    return {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
      position: validPos.includes(cfgPos)
        ? cfgPos
        : validPos.includes(s.position)
          ? s.position
          : 'bottom',
      color: typeof s.color === 'string' && HEX.test(s.color) ? s.color.toUpperCase() : '#FFFFFF',
      highlight_color: typeof s.highlight_color === 'string' && HEX.test(s.highlight_color) ? s.highlight_color.toUpperCase() : '#FFE600',
      highlight_keywords: Array.isArray(s.highlight_keywords) ? s.highlight_keywords : [],
      karaoke: Boolean(s.karaoke),
      offset_sec: typeof clip.edit_config_json?.subtitle_offset_sec === 'number'
        ? clamp(round2(clip.edit_config_json.subtitle_offset_sec), -2, 2)
        : typeof s.offset_sec === 'number'
          ? clamp(round2(s.offset_sec), -2, 2)
          : 0,
    }
  })

  const [subtitlePos, setSubtitlePos] = useState(() =>
    resolveOverlayPos(
      clip.edit_config_json?.subtitle_pos,
      defaultSubtitlePos(
        ['top', 'middle', 'bottom', 'seam'].includes(clip.edit_config_json?.subtitle_position)
          ? clip.edit_config_json.subtitle_position
          : clip.edit_config_json?.subtitle?.position || 'bottom',
      ),
    ),
  )
  const [hookPos, setHookPos] = useState(() =>
    resolveOverlayPos(clip.edit_config_json?.hook_pos, defaultHookPos()),
  )
  const [selectedOverlay, setSelectedOverlay] = useState(null)
  const [subtitleMaxWidth, setSubtitleMaxWidth] = useState(() => {
    const w = Number(clip.edit_config_json?.subtitle_max_width)
    return Number.isFinite(w) ? clamp(w, 0.3, 0.95) : 0.88
  })
  const [hookFontSize, setHookFontSize] = useState(() => {
    const fs = Number(clip.edit_config_json?.hook_banner?.font_size ?? clip.edit_config_json?.hook_font_size)
    return Number.isFinite(fs) ? clamp(Math.round(fs), 24, 120) : 64
  })
  const [hookMaxWidth, setHookMaxWidth] = useState(() => {
    const w = Number(clip.edit_config_json?.hook_banner?.max_width ?? clip.edit_config_json?.hook_max_width)
    return Number.isFinite(w) ? clamp(w, 0.3, 0.95) : 0.88
  })
  const [hookColor, setHookColor] = useState(() => {
    const c = clip.edit_config_json?.hook_banner?.color
    return typeof c === 'string' && HEX.test(c) ? c.toUpperCase() : '#FFFFFF'
  })
  const [draggingOverlay, setDraggingOverlay] = useState(null)
  const [snapGuide, setSnapGuide] = useState({ x: false, y: false })
  const dragOverlayRef = useRef({ type: null, startX: 0, startY: 0, initialPos: { x: 0.5, y: 0.5 } })

  const [rows, setRows] = useState(() =>
    (clip.subtitle_json || []).map((s) => ({
      id: nextRowId(),
      start: secStr(s.start),
      end: secStr(s.end),
      text: s.text ?? '',
      words: Array.isArray(s.words) ? s.words : undefined,
    })),
  )

  const updateRowText = (id, newText) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, text: newText, words: undefined } : r)))
    setSaveState('idle')
  }

  const [rowErrors, setRowErrors] = useState({})
  const [renderJob, setRenderJob] = useState(clip.latest_render_job || null)
  const [previewMode, setPreviewMode] = useState('live') // 'live' | 'mp4'
  const [renderBusy, setRenderBusy] = useState(false)
  const [renderError, setRenderError] = useState(null)
  const [pollNonce, setPollNonce] = useState(0)
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 })
  const [videoSize, setVideoSize] = useState({ w: 0, h: 0 })
  const [agentNotesOpen, setAgentNotesOpen] = useState(false)

  // Target aspect ratio float: 9/16, 1/1, 3/4, 16/9
  const targetRatio = useMemo(() => {
    switch (aspectRatio) {
      case '1:1':
        return 1
      case '3:4':
        return 3 / 4
      case '16:9':
        return 16 / 9
      case '9:16':
      default:
        return 9 / 16
    }
  }, [aspectRatio])

  // Dimensi piksel bingkai preview presisi terhadap luas stage
  const { boxW, boxH } = useMemo(() => {
    const sw = stageSize.w
    const sh = stageSize.h
    if (!sw || !sh) {
      return { boxW: 300, boxH: Math.round(300 / targetRatio) }
    }
    const availW = Math.max(120, sw - (sw < 400 ? 16 : 32))
    const availH = Math.max(120, sh - (sh < 400 ? 16 : 32))

    if (availW / availH > targetRatio) {
      const h = availH
      const w = Math.round(h * targetRatio)
      return { boxW: w, boxH: h }
    } else {
      const w = availW
      const h = Math.round(w / targetRatio)
      return { boxW: w, boxH: h }
    }
  }, [stageSize.w, stageSize.h, targetRatio])

  // Scale factor kanvas virtual ke kotak preview
  const stageScale = useMemo(() => {
    if (!boxW || !virtualDims.w) return 1
    return boxW / virtualDims.w
  }, [boxW, virtualDims.w])

  const [autoEditing, setAutoEditing] = useState(false)
  const [currentClip, setCurrentClip] = useState(clip)
  const [isBuffering, setIsBuffering] = useState(false)

  const videoRef = useRef(null)
  const mp4VideoRef = useRef(null)
  const canvasRef = useRef(null)
  const stageRef = useRef(null)
  const timelineTrackRef = useRef(null)
  const isDraggingPlayhead = useRef(false)
  const isDraggingCrop = useRef(false)
  const isSeekingRef = useRef(false)
  const abortControllerRef = useRef(null)
  const dragStartCrop = useRef({ startX: 0, initialCrop: 0 })

  const handleOverlayPointerDown = (event, type) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const pos = type === 'subtitle' ? subtitlePos : hookPos
    dragOverlayRef.current = { type, startX: event.clientX, startY: event.clientY, initialPos: pos }
    setDraggingOverlay(type)
  }

  const handleOverlayPointerMove = (event) => {
    const drag = dragOverlayRef.current
    if (!drag.type || !stageScale) return
    event.stopPropagation()
    const raw = {
      x: drag.initialPos.x + (event.clientX - drag.startX) / (virtualDims.w * stageScale),
      y: drag.initialPos.y + (event.clientY - drag.startY) / (virtualDims.h * stageScale),
    }
    const next = resolveOverlayPos(raw)
    const snapped = { ...next }
    const xSnap = Math.abs(next.x - 0.5) <= 0.02
    const ySnap = Math.abs(next.y - 0.5) <= 0.02
    if (xSnap) snapped.x = 0.5
    if (ySnap) snapped.y = 0.5
    if (drag.type === 'subtitle') setSubtitlePos(snapped)
    else setHookPos(snapped)
    setSnapGuide({ x: xSnap, y: ySnap })
    setSaveState('idle')
  }

  const handleOverlayPointerUp = (event) => {
    event.stopPropagation()
    dragOverlayRef.current.type = null
    setDraggingOverlay(null)
    setSnapGuide({ x: false, y: false })
  }

  const isBlur = layoutMode === 'blur' || layoutMode === 'blur_bg'

  const drawBlurFrame = () => {
    if ((!isBlur && layoutMode !== 'gaming_split') || !canvasRef.current || !videoRef.current) return
    const v = videoRef.current
    if (v.readyState < 2 || !v.videoWidth || !v.videoHeight) return
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    try {
      if (layoutMode !== 'gaming_split') {
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
        return
      }
      const g = gaming
      const cw = canvas.width
      const ch = canvas.height
      const vw = v.videoWidth
      const vh = v.videoHeight
      const split = g.split_ratio
      const isHoriz = g.facecam_position === 'left' || g.facecam_position === 'right'
      const even = (val) => Math.max(2, Math.round(val / 2) * 2)

      const camW = isHoriz ? even(cw * split) : cw
      const camH = isHoriz ? ch : even(ch * split)
      const gameW = isHoriz ? cw - camW : cw
      const gameH = isHoriz ? ch : ch - camH

      const camX = g.facecam_position === 'right' ? gameW : 0
      const camY = g.facecam_position === 'bottom' ? gameH : 0
      const gameX = g.facecam_position === 'left' ? camW : 0
      const gameY = g.facecam_position === 'top' ? camH : 0

      ctx.fillStyle = '#050505'
      ctx.fillRect(0, 0, cw, ch)

      // 1. Facecam cover or contain crop from gaming.facecam_box + facecam_focus
      const b = g.facecam_box
      const boxX = clamp(b.x * vw, 0, vw - 1)
      const boxY = clamp(b.y * vh, 0, vh - 1)
      const boxW = clamp(b.w * vw, 1, vw - boxX)
      const boxH = clamp(b.h * vh, 1, vh - boxY)
      if (g.facecam_fit === 'contain') {
        ctx.fillStyle = '#000000'
        ctx.fillRect(camX, camY, camW, camH)
        const scale = Math.min(camW / Math.max(1, boxW), camH / Math.max(1, boxH))
        const dw = boxW * scale
        const dh = boxH * scale
        const dx = camX + (camW - dw) / 2
        const dy = camY + (camH - dh) / 2
        ctx.drawImage(v, boxX, boxY, boxW, boxH, dx, dy, dw, dh)
      } else {
        const camTargetAspect = camW / Math.max(1, camH)
        const boxAspect = boxW / Math.max(1, boxH)
        let fBaseW = boxW
        let fBaseH = boxH
        if (boxAspect > camTargetAspect) {
          fBaseW = boxH * camTargetAspect
        } else {
          fBaseH = boxW / camTargetAspect
        }
        const cf = g.facecam_focus || { x: 0.5, y: 0.5, zoom: 1.0 }
        const fZoom = Math.max(1, cf.zoom || 1)
        const fSw = fBaseW / fZoom
        const fSh = fBaseH / fZoom
        const fSx = clamp(boxX + (boxW - fSw) * (cf.x ?? 0.5), boxX, boxX + boxW - fSw)
        const fSy = clamp(boxY + (boxH - fSh) * (cf.y ?? 0.5), boxY, boxY + boxH - fSh)
        ctx.drawImage(v, fSx, fSy, fSw, fSh, camX, camY, camW, camH)
      }

      // 2. Gameplay cover crop with focus + zoom
      const gameTargetAspect = gameW / Math.max(1, gameH)
      const videoAspect = vw / vh
      const zoom = Math.max(1, g.gameplay_focus.zoom)
      let gBaseW = vw
      let gBaseH = vh
      if (videoAspect > gameTargetAspect) {
        gBaseW = vh * gameTargetAspect
      } else {
        gBaseH = vw / gameTargetAspect
      }
      const gCropW = gBaseW / zoom
      const gCropH = gBaseH / zoom
      const gSx = clamp((vw - gCropW) * g.gameplay_focus.x, 0, vw - gCropW)
      const gSy = clamp((vh - gCropH) * g.gameplay_focus.y, 0, vh - gCropH)
      ctx.drawImage(v, gSx, gSy, gCropW, gCropH, gameX, gameY, gameW, gameH)

      // 3. Divider at seam
      if (g.divider_height > 0) {
        ctx.fillStyle = g.divider_color
        if (isHoriz) {
          const seamX = g.facecam_position === 'left' ? camW : gameW
          ctx.fillRect(Math.round(seamX - g.divider_height / 2), 0, g.divider_height, ch)
        } else {
          const seamY = g.facecam_position === 'top' ? camH : gameH
          ctx.fillRect(0, Math.round(seamY - g.divider_height / 2), cw, g.divider_height)
        }
      }
    } catch { /* ignore decode errors */ }
  }

  const drawFrameRef = useRef(drawBlurFrame)
  drawFrameRef.current = drawBlurFrame

  // Gambar blur background / gaming_split saat komponen siap, state berubah, atau pause/seek
  const needCanvas = isBlur || layoutMode === 'gaming_split'
  useEffect(() => {
    if (!needCanvas) return
    drawFrameRef.current()
  }, [needCanvas, layoutMode, gaming, virtualDims.w, virtualDims.h, videoSize, currentTime])

  useEffect(() => {
    if (!needCanvas || !playing) return
    let animId
    const loop = () => {
      drawFrameRef.current()
      animId = requestAnimationFrame(loop)
    }
    animId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(animId)
  }, [needCanvas, playing])

  // Trigger Run Auto-Editor Agent (force: true)
  const handleRunAutoEditor = async () => {
    if (autoEditing) return
    setAutoEditing(true)
    try {
      await prepareClip(currentClip.id, { force: true })

      if (!currentClip.project_id) {
        setAutoEditing(false)
        return
      }

      let attempts = 0
      const pollTimer = setInterval(async () => {
        attempts++
        try {
          const projectData = await getProject(currentClip.project_id)
          const updated = projectData?.clips?.find((c) => c.id === currentClip.id)
          if (updated && updated.prepare_status === 'ready') {
            clearInterval(pollTimer)
            setAutoEditing(false)
            setCurrentClip(updated)

            const cfg = updated.edit_config_json || {}
            if (cfg.aspect_ratio && ['9:16', '1:1', '3:4', '16:9'].includes(cfg.aspect_ratio)) {
              setAspectRatio(cfg.aspect_ratio)
            }
            if (cfg.crop_x != null) setCropX(round3(cfg.crop_x))
            if (cfg.layout_mode) setLayoutMode(cfg.layout_mode === 'blur' ? 'blur_bg' : cfg.layout_mode)
            if (cfg.gaming) setGaming(normalizeGaming(cfg.gaming))
            if (cfg.hook_banner) setHookBanner(cfg.hook_banner)
            if (cfg.hook_font) setHookFont(cfg.hook_font)
            if (cfg.subtitle_font) setSubtitleFont(cfg.subtitle_font)
            if (updated.suggested_caption) setCaption(updated.suggested_caption)
            if (cfg.subtitle_font_size) setSubtitleFontSize(clamp(cfg.subtitle_font_size, 32, 96))
            if (cfg.subtitle) setSubtitle((prev) => ({ ...prev, ...cfg.subtitle }))
            if (cfg.subtitle_pos) {
              setSubtitlePos(resolveOverlayPos(cfg.subtitle_pos, defaultSubtitlePos(cfg.subtitle_position || cfg.subtitle?.position || 'bottom')))
            } else if (cfg.subtitle_position || cfg.subtitle?.position) {
              setSubtitlePos(defaultSubtitlePos(cfg.subtitle_position || cfg.subtitle?.position))
            }
            if (cfg.hook_pos) {
              setHookPos(resolveOverlayPos(cfg.hook_pos, defaultHookPos()))
            }
            if (Array.isArray(cfg.cuts) && cfg.cuts.length > 0) {
              setCuts(
                cfg.cuts.map((cut) => ({
                  id: nextRowId(),
                  start: clamp(round3(Number(cut.start ?? 0)), 0, duration - 0.1),
                  end: clamp(round3(Number(cut.end ?? duration)), 0.1, duration),
                  active: cut.active !== false,
                })),
              )
            }
            setSaveState('saved')
          }
        } catch { /* continue polling */ }
        if (attempts > 30) {
          clearInterval(pollTimer)
          setAutoEditing(false)
        }
      }, 1500)
    } catch (err) {
      alert(`Gagal menjalankan Auto-Editor: ${err.message}`)
      setAutoEditing(false)
    }
  }

  const updateFacecamBox = (nextBox) => {
    setGaming((p) => sanitizeGaming({ ...p, facecam_box: nextBox }))
    setSaveState('idle')
  }

  const updateFacecamBoxPct = (key, rawPercent) => {
    const pct = Number(rawPercent)
    if (!Number.isFinite(pct)) return
    const val = clamp(pct / 100, key === 'w' || key === 'h' ? 0.04 : 0, 1)
    setGaming((p) => sanitizeGaming({ ...p, facecam_box: { ...p.facecam_box, [key]: val } }))
    setSaveState('idle')
  }

  const seekTo = (t) => {
    const v = videoRef.current
    if (!v) return
    const clamped = clamp(t, 0, duration)
    isSeekingRef.current = true
    try {
      v.currentTime = clamped
    } catch { /* ignore */ }
    setCurrentTime(clamped)
  }

  // Auto-skip inactive segments during playback with isSeekingRef guard
  const handleTimeUpdate = () => {
    const v = videoRef.current
    if (!v) return
    const t = v.currentTime
    setCurrentTime(t)
    drawBlurFrame()

    if (isSeekingRef.current || v.seeking || isBuffering) return

    const activeCuts = cuts.filter((c) => c.active)
    const inActiveCut = activeCuts.some((c) => t >= c.start && t < c.end)

    if (!inActiveCut && activeCuts.length > 0) {
      const nextCut = activeCuts.find((c) => c.start > t)
      const targetSec = nextCut ? nextCut.start : activeCuts[0].start
      isSeekingRef.current = true
      try {
        v.currentTime = targetSec
      } catch { /* ignore */ }
      setCurrentTime(targetSec)
    }
  }

  const togglePlay = async () => {
    const v = videoRef.current
    if (!v || videoError) return
    if (!v.paused) {
      v.pause()
      return
    }
    const activeCuts = cuts.filter((c) => c.active)
    const inCut = activeCuts.some((c) => v.currentTime >= c.start && v.currentTime < c.end)
    if (!inCut && activeCuts.length > 0) {
      isSeekingRef.current = true
      v.currentTime = activeCuts[0].start
      setCurrentTime(activeCuts[0].start)
    }
    try {
      await v.play()
    } catch { /* ignore */ }
  }

  // Split segmen di posisi playhead
  const splitAtPlayhead = () => {
    const t = round3(currentTime)
    const targetIdx = cuts.findIndex((c) => t > c.start + 0.25 && t < c.end - 0.25)
    if (targetIdx === -1) return

    const target = cuts[targetIdx]
    const seg1 = { id: nextRowId(), start: target.start, end: t, active: target.active }
    const seg2 = { id: nextRowId(), start: t, end: target.end, active: target.active }

    const nextCuts = [...cuts.slice(0, targetIdx), seg1, seg2, ...cuts.slice(targetIdx + 1)]
    setSelectedCutId(seg2.id)
    pushHistory(nextCuts)
  }

  // Toggle Aktif Segmen
  const toggleCutActive = (id) => {
    const nextCuts = cuts.map((c) => (c.id === id ? { ...c, active: !c.active } : c))
    pushHistory(nextCuts)
  }

  const deleteSelectedCut = () => {
    if (!selectedCutId) return
    toggleCutActive(selectedCutId)
  }

  // Trim handle drag (left / right)
  const handleTrimDrag = (e, cutId, edge) => {
    e.stopPropagation()
    const track = timelineTrackRef.current
    if (!track) return

    const rect = track.getBoundingClientRect()
    const onMove = (moveEvent) => {
      const x = clamp(moveEvent.clientX - rect.left, 0, rect.width)
      const t = round2((x / rect.width) * duration)

      setCuts((prev) =>
        prev.map((c) => {
          if (c.id !== cutId) return c
          if (edge === 'left') {
            const newStart = clamp(t, 0, c.end - 0.2)
            return { ...c, start: newStart }
          } else {
            const newEnd = clamp(t, c.start + 0.2, duration)
            return { ...c, end: newEnd }
          }
        }),
      )
      setSaveState('idle')
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Timeline scrub / click to seek
  const handleTimelineScrub = (e) => {
    const track = timelineTrackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    const x = clamp(e.clientX - rect.left, 0, rect.width)
    seekTo((x / rect.width) * duration)
  }

  const handleTimelinePointerDown = (e) => {
    isDraggingPlayhead.current = true
    handleTimelineScrub(e)
    const onMove = (moveEvent) => {
      if (isDraggingPlayhead.current) handleTimelineScrub(moveEvent)
    }
    const onUp = () => {
      isDraggingPlayhead.current = false
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Keyboard Shortcuts: Space, S, Delete/Backspace, Ctrl+Z
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.code === 'KeyS') {
        e.preventDefault()
        splitAtPlayhead()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        deleteSelectedCut()
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault()
        handleUndo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cuts, selectedCutId, currentTime, playing])

  // Canvas Resize Observer
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      setStageSize({ w: rect.width, h: rect.height })
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [aspectRatio])

  // Geometri Canvas Stage berdasarkan aspectRatio dan virtualDims (1080p target FFmpeg)
  const geom = useMemo(() => {
    const sw = stageSize.w
    const sh = stageSize.h
    const vw = videoSize.w || 1920
    const vh = videoSize.h || 1080
    if (!sw || !sh || !virtualDims.w || !virtualDims.h) return null

    const videoAspect = vw / vh
    const targetAspect = virtualDims.w / virtualDims.h

    // Pada kanvas virtual (virtualDims.w x virtualDims.h):
    let dispW, dispH, range
    if (videoAspect >= targetAspect) {
      dispH = virtualDims.h
      dispW = virtualDims.h * videoAspect
      range = Math.max(0, dispW - virtualDims.w)
    } else {
      dispW = virtualDims.w
      dispH = virtualDims.w / videoAspect
      range = 0
    }

    return { dispW, dispH, range, videoAspect, targetAspect }
  }, [stageSize, videoSize, virtualDims])

  // Drag-to-Pan Crop (diukur terhadap ukuran riil di layar)
  const handlePointerDownCanvas = (e) => {
    if (isBlur || !geom || geom.range <= 0) return
    isDraggingCrop.current = true
    dragStartCrop.current = { startX: e.clientX, initialCrop: cropX }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMoveCanvas = (e) => {
    if (!isDraggingCrop.current || !geom?.range || !stageScale) return
    const screenRange = geom.range * stageScale
    if (screenRange <= 0) return
    const deltaX = e.clientX - dragStartCrop.current.startX
    const newCrop = clamp(dragStartCrop.current.initialCrop - deltaX / screenRange, 0, 1)
    setCropX(round3(newCrop))
    setSaveState('idle')
  }

  const handlePointerUpCanvas = (e) => {
    isDraggingCrop.current = false
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch { /* ignore */ }
  }

  // Mini-preview gaming: drag/resize kotak facecam + geser fokus gameplay
  const gamingPreviewRef = useRef(null)
  const gamingDrag = useRef(null)
  const [lockFacecamAspect, setLockFacecamAspect] = useState(true)

  const facecamBoxFromPoint = (clientX, clientY) => {
    const el = gamingPreviewRef.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return { nx: clamp((clientX - r.left) / r.width, 0, 1), ny: clamp((clientY - r.top) / r.height, 0, 1) }
  }

  const handleGamingPointerDown = (mode) => (e) => {
    e.stopPropagation()
    const pt = facecamBoxFromPoint(e.clientX, e.clientY)
    if (!pt) return
    gamingDrag.current = {
      mode,
      startX: pt.nx,
      startY: pt.ny,
      origin: { ...gaming.facecam_box },
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handleGamingPointerMove = (e) => {
    const d = gamingDrag.current
    if (!d) return
    const pt = facecamBoxFromPoint(e.clientX, e.clientY)
    if (!pt) return
    setGaming((p) => {
      const o = d.origin
      let { x, y, w, h } = o
      if (d.mode === 'move') {
        x = clamp(round3(o.x + (pt.nx - d.startX)), 0, round3(1 - o.w))
        y = clamp(round3(o.y + (pt.ny - d.startY)), 0, round3(1 - o.h))
      } else {
        const right = o.x + o.w
        const bottom = o.y + o.h
        if (d.mode === 'se') {
          w = clamp(round3(pt.nx - o.x), 0.08, round3(1 - o.x))
          h = clamp(round3(pt.ny - o.y), 0.08, round3(1 - o.y))
          if (lockFacecamAspect) {
            const s = Math.min(w, h, 1 - o.x, 1 - o.y)
            w = round3(Math.max(0.08, s))
            h = w
          }
        } else if (d.mode === 'sw') {
          const nx = clamp(round3(pt.nx), 0, round3(right - 0.08))
          w = round3(right - nx)
          h = clamp(round3(pt.ny - o.y), 0.08, round3(1 - o.y))
          if (lockFacecamAspect) {
            const s = Math.min(w, h, right, 1 - o.y)
            w = round3(Math.max(0.08, s))
            h = w
            x = round3(right - w)
          } else {
            x = nx
          }
        } else if (d.mode === 'ne') {
          w = clamp(round3(pt.nx - o.x), 0.08, round3(1 - o.x))
          const ny = clamp(round3(pt.ny), 0, round3(bottom - 0.08))
          h = round3(bottom - ny)
          if (lockFacecamAspect) {
            const s = Math.min(w, h, 1 - o.x, bottom)
            w = round3(Math.max(0.08, s))
            h = w
            y = round3(bottom - h)
          } else {
            y = ny
          }
        } else if (d.mode === 'nw') {
          const nx = clamp(round3(pt.nx), 0, round3(right - 0.08))
          const ny = clamp(round3(pt.ny), 0, round3(bottom - 0.08))
          w = round3(right - nx)
          h = round3(bottom - ny)
          if (lockFacecamAspect) {
            const s = Math.min(w, h, right, bottom)
            w = round3(Math.max(0.08, s))
            h = w
            x = round3(right - w)
            y = round3(bottom - h)
          } else {
            x = nx
            y = ny
          }
        }
      }
      return { ...p, facecam_box: { x, y, w, h } }
    })
    setSaveState('idle')
  }

  const handleGamingPointerUp = (e) => {
    gamingDrag.current = null
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch { /* ignore */ }
  }

  const handleGamingFocus = (e) => {
    const el = gamingPreviewRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    setGaming((p) => ({ ...p, gameplay_focus: { x: clamp(round3((e.clientX - r.left) / r.width), 0, 1), y: clamp(round3((e.clientY - r.top) / r.height), 0, 1) } }))
    setSaveState('idle')
  }

  // Debounced Auto-Save (800ms)
  useEffect(() => {
    if (saveState !== 'idle') return
    const timer = setTimeout(() => {
      handleSave()
    }, 800)
    return () => clearTimeout(timer)
  }, [cuts, cropX, layoutMode, gaming, hookBanner, hookFont, subtitleFont, caption, subtitle, subtitleFontSize, subtitlePos, hookPos, rows, aspectRatio, bgm, saveState])

  const handleSave = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    const controller = new AbortController()
    abortControllerRef.current = controller

    const errors = validateRows(rows, duration)
    if (Object.keys(errors).length > 0) {
      setRowErrors(errors)
      setSaveError('422: Periksa baris subtitle yang ditandai.')
      setSaveState('error')
      return
    }

    const sortedSubs = rows
      .map((cue, idx) => {
        const text = String(cue.text ?? '').trim()
        const rawStart = Number(cue.start)
        const rawEnd = Number(cue.end)
        const s = clamp(round3(Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0), 0, duration)
        let e = clamp(round3(Number.isFinite(rawEnd) ? Math.max(0, rawEnd) : 0), 0, duration + 0.5)

        if (e <= s) {
          e = round3(s + 0.05)
        }

        return {
          id: String(cue.id ?? idx + 1),
          start: s,
          end: e,
          text,
          ...(Array.isArray(cue.words) ? { words: cue.words } : {}),
        }
      })
      .filter((r) => r.text.length > 0 && r.end >= r.start)
      .sort((a, b) => a.start - b.start)

    const sortedCuts = cuts
      .map((c) => ({
        start: clamp(round3(Number(c.start ?? 0)), 0, duration),
        end: clamp(round3(Number(c.end ?? duration)), 0, duration),
        active: c.active !== false,
      }))
      .filter((c) => c.end > c.start)
      .sort((a, b) => a.start - b.start)

    const safeCuts = sortedCuts.length > 0 ? sortedCuts : [{ start: 0, end: duration, active: true }]
    const safeCropX = clamp(round3(Number(cropX) || 0.5), 0, 1)
    const safeOffset = clamp(round2(Number(subtitle.offset_sec) || 0), -2, 2)
    const safeFontSize = clamp(Math.round(Number(subtitleFontSize)) || 64, 32, 96)

    setSaveState('saving')
    setSaveError(null)

    try {
      await patchClipConfig(
        clip.id,
        {
          edit_config: {
            aspect_ratio: ['9:16', '1:1', '3:4', '16:9'].includes(aspectRatio) ? aspectRatio : '9:16',
            crop_x: safeCropX,
            layout_mode: layoutMode,
            gaming: sanitizeGaming(gaming),
            hook_banner: {
              enabled: Boolean(hookBanner.enabled),
              text: String(hookBanner.text || '').trim(),
              font_size: clamp(Math.round(Number(hookFontSize)) || 64, 24, 120),
              max_width: clamp(round2(Number(hookMaxWidth) || 0.88), 0.3, 0.95),
              color: HEX.test(hookColor) ? hookColor.toUpperCase() : '#FFFFFF',
            },
            hook_font: hookFont,
            subtitle_font: subtitleFont,
            subtitle_max_width: clamp(round2(Number(subtitleMaxWidth) || 0.88), 0.3, 0.95),
            cuts: safeCuts,
            subtitle_position: subtitle.position,
            subtitle_pos: resolveOverlayPos(subtitlePos, defaultSubtitlePos(subtitle.position)),
            hook_pos: resolveOverlayPos(hookPos, defaultHookPos()),
            subtitle_offset_sec: safeOffset,
            subtitle_font_size: safeFontSize,
            subtitle: {
              enabled: Boolean(subtitle.enabled),
              position: subtitle.position,
              font_size: safeFontSize,
              color: HEX.test(subtitle.color) ? subtitle.color.toUpperCase() : '#FFFFFF',
              highlight_color: HEX.test(subtitle.highlight_color) ? subtitle.highlight_color.toUpperCase() : '#FFE600',
              highlight_keywords: subtitle.highlight_keywords,
              karaoke: Boolean(subtitle.karaoke),
              offset_sec: safeOffset,
            },
            bgm: bgm.id ? { id: bgm.id, volume: clamp(Number(bgm.volume) || 0.35, 0, 1) } : { id: '', volume: 0.35 },
          },
          suggested_caption: caption,
          subtitles: sortedSubs,
        },
        { signal: controller.signal },
      )
      setSaveState('saved')
      return true
    } catch (err) {
      if (err?.name === 'AbortError') return false
      const status = err?.status ? `${err.status}` : ''
      if (err?.status === 422 && err?.body?.errors) {
        console.warn('[save] 422', err.body.errors)
      }
      const firstValidationErr = err?.body?.errors
        ? Object.values(err.body.errors).flat()[0]
        : null
      const msg = firstValidationErr || err?.message || 'Gagal menyimpan'
      setSaveError(status ? `${status}: ${msg}` : msg)
      setSaveState('error')
      return false
    }
  }

  const handleRender = async () => {
    if (renderBusy) return
    setRenderBusy(true)
    setRenderError(null)
    try {
      if (saveState !== 'saved') {
        const ok = await handleSave()
        if (!ok) {
          setRenderError('Gagal menyimpan perubahan sebelum render.')
          return
        }
      }
      const res = await renderClip(clip.id)
      setRenderJob(res?.data)
    } catch (err) {
      setRenderError(err?.message || 'Gagal memulai render.')
    } finally {
      setRenderBusy(false)
    }
  }

  // Render Polling
  useEffect(() => {
    if (!renderJob || (renderJob.status !== 'queued' && renderJob.status !== 'rendering')) return
    let cancelled = false
    let timer

    const poll = async () => {
      try {
        const data = await getRenderJob(renderJob.id)
        if (cancelled) return
        setRenderJob(data)
        if (data.status === 'queued' || data.status === 'rendering') {
          timer = setTimeout(poll, 1500)
        }
      } catch (err) {
        if (!cancelled) setRenderError(err?.message || 'Polling gagal.')
      }
    }

    timer = setTimeout(poll, 1500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [renderJob?.id, renderJob?.status, pollNonce])

  // Subtitle chunking 2-3 kata per baris identik dengan splitViralSubtitles di worker
  const activeViralSub = useMemo(() => {
    if (!subtitle.enabled) return null
    const effectiveTime = currentTime - (Number(subtitle.offset_sec) || 0)
    const validRows = rows
      .filter((r) => String(r.text ?? '').trim().length > 0)
      .map((r) => ({
        start: Number(r.start) || 0,
        end: Number(r.end) || 0,
        text: String(r.text ?? '').trim(),
      }))
      .filter((r) => r.end > r.start)

    const chunks = splitViralSubtitlesPreview(validRows, { maxWordsPerLine: 3 })
    const activeChunk = chunks.find((c) => effectiveTime >= c.start && effectiveTime < c.end)
    if (!activeChunk) return null

    const parentRow = rows.find((r) => {
      const s = Number(r.start) || 0
      const e = Number(r.end) || 0
      return effectiveTime >= s && effectiveTime < e
    })
    return {
      ...activeChunk,
      words: Array.isArray(parentRow?.words) ? parentRow.words : null,
      effectiveTime,
    }
  }, [subtitle.enabled, subtitle.offset_sec, currentTime, rows])

  // Perhitungan layout margin vertical identik dengan subtitleLayout di subtitleShift.js
  const subtitleVirtualMarginV = useMemo(() => {
    const scale = virtualDims.h / 1920
    if (subtitle.position === 'middle') return 0
    if (subtitle.position === 'top') {
      const raw = hookBanner.enabled && hookBanner.text ? 340 : 160
      return Math.round(raw * scale)
    }
    return Math.round(240 * scale)
  }, [subtitle.position, hookBanner.enabled, hookBanner.text, virtualDims.h])

  const bannerVirtualMarginV = useMemo(() => {
    const scale = virtualDims.h / 1920
    return Math.round(120 * scale)
  }, [virtualDims.h])

  const bannerVirtualFontSize = useMemo(() => {
    const scale = virtualDims.w / 1080
    return Math.round(56 * scale)
  }, [virtualDims.w])

  const subtitleVirtualFontSize = useMemo(() => {
    const scale = virtualDims.w / 1080
    return Math.round(scale * subtitleFontSize)
  }, [virtualDims.w, subtitleFontSize])

  const totalOutputDuration = cuts
    .filter((c) => c.active)
    .reduce((acc, c) => acc + Math.max(0, c.end - c.start), 0)

  const rulerTicks = useMemo(() => {
    const ticks = []
    const step = duration > 60 ? 10 : 5
    for (let t = 0; t <= duration; t += step) {
      ticks.push(t)
    }
    return ticks
  }, [duration])

  return (
    <div className="flex min-h-screen h-auto w-full flex-col overflow-x-hidden bg-void text-ink select-none lg:h-screen lg:overflow-hidden">
      {/* 1. Top Header Bar (h-14) */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/95 px-3 py-2 sm:px-4 lg:h-14 lg:flex-nowrap lg:py-0 z-40">
        {/* Kiri: Tombol Kembali, Judul Klip & Badge Rasio */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Kembali
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="truncate text-xs sm:text-sm font-semibold text-zinc-100 max-w-[120px] sm:max-w-xs md:max-w-md" title={clip.title}>
              {clip.title}
            </h2>
            <span className="hidden shrink-0 rounded-md border border-zinc-700/80 bg-zinc-800/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-accent sm:inline-block">
              {aspectRatio} • {virtualDims.w}×{virtualDims.h}
            </span>
          </div>
        </div>

        {/* Kanan: Pill Auto-Save, Auto-Edit AI & Export MP4 */}
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <span
              title={saveError || ''}
              className={`hidden sm:inline max-w-[140px] truncate ${
                saveState === 'saved'
                  ? 'text-ok'
                  : saveState === 'saving'
                    ? 'text-accent'
                    : saveState === 'error'
                      ? 'text-fail'
                      : 'text-zinc-500'
              }`}
            >
              {saveState === 'saved'
                ? '● Tersimpan'
                : saveState === 'saving'
                  ? '● Menyimpan…'
                  : saveState === 'error'
                    ? `● Gagal`
                    : '● Belum simpan'}
            </span>
            {saveState === 'error' && (
              <button
                type="button"
                onClick={handleSave}
                className="rounded border border-fail/40 bg-fail/10 px-1.5 py-0.5 text-[10px] text-fail hover:bg-fail/20"
              >
                Coba Lagi
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleRunAutoEditor}
            disabled={autoEditing}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-2.5 text-xs font-medium text-accent hover:bg-accent/20 transition disabled:opacity-50"
            title="Jalankan ulang Auto-Editor Agent untuk mencari framing & pacing baru"
          >
            {autoEditing ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
                <span className="hidden sm:inline">Menganalisis…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Auto-Edit AI</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className="inline-flex h-8 items-center justify-center rounded-lg bg-accent px-3.5 text-xs font-bold text-void hover:bg-accent-2 shadow-sm transition"
          >
            Export MP4
          </button>
        </div>
      </header>

      {/* 2. Area Utama (Responsif: Kolom Bertumpuk di Mobile, 2 Kolom di Desktop) */}
      <div className="flex flex-1 flex-col lg:flex-row min-h-0 min-w-0 overflow-y-auto lg:overflow-hidden">
        {/* Kolom Kiri: Studio Stage + Timeline Multi-Cut */}
        <div className="flex flex-col min-w-0 shrink-0 lg:flex-1 lg:overflow-hidden">
          {/* A. Studio Stage: Background Grid Halus & Bingkai Preview Presisi */}
          <div
            ref={stageRef}
            className="flex min-h-[300px] flex-1 flex-col items-center justify-center bg-[#09090b] relative overflow-hidden p-2 sm:p-4 select-none lg:min-h-0"
            style={{
              backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {/* Toggle Preview Editan vs Hasil Render MP4 */}
            {renderJob?.status === 'done' && (
              <div className="absolute top-3 z-30 flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900/95 p-1 text-xs shadow-lg backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setPreviewMode('live')}
                  className={`rounded px-2.5 py-1 font-medium transition ${
                    previewMode === 'live'
                      ? 'bg-accent text-void font-bold shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  Live Preview Editan
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('mp4')}
                  className={`rounded px-2.5 py-1 font-medium transition ${
                    previewMode === 'mp4'
                      ? 'bg-accent text-void font-bold shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  Hasil Render MP4
                </button>
              </div>
            )}

            {/* Kotak Bingkai Preview Presisi */}
            <div
              style={{
                width: `${boxW}px`,
                height: `${boxH}px`,
              }}
              onPointerDown={handlePointerDownCanvas}
              onPointerMove={handlePointerMoveCanvas}
              onPointerUp={handlePointerUpCanvas}
              onPointerCancel={handlePointerUpCanvas}
              className={`relative overflow-hidden rounded-xl border border-zinc-700/80 bg-black shadow-2xl transition-[width,height] duration-200 ${
                previewMode === 'live' && !isBlur && geom?.range > 0 ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              {/* Mode MP4 Render Player */}
              {previewMode === 'mp4' && renderJob?.status === 'done' ? (
                <div className="relative h-full w-full bg-black flex items-center justify-center">
                  <video
                    ref={mp4VideoRef}
                    src={`/api/render-jobs/${renderJob.id}/download`}
                    controls
                    autoPlay
                    playsInline
                    className="h-full w-full object-contain"
                  />
                </div>
              ) : (
                /* Virtual Resolution Canvas (Skala 1:1 dengan FFmpeg PlayRes) */
                <div
                  style={{
                    width: `${virtualDims.w}px`,
                    height: `${virtualDims.h}px`,
                    transform: `scale(${stageScale})`,
                    transformOrigin: 'top left',
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    overflow: 'hidden',
                  }}
                  className="bg-black select-none"
                >
                  {/* Blur Background / Gaming Split Canvas Layer */}
                  {(isBlur || layoutMode === 'gaming_split') && (
                    <div
                      className="absolute inset-0 pointer-events-none overflow-hidden"
                      style={{ zIndex: layoutMode === 'gaming_split' ? 10 : 0 }}
                    >
                      <canvas
                        ref={canvasRef}
                        width={layoutMode === 'gaming_split' ? virtualDims.w : 270}
                        height={layoutMode === 'gaming_split' ? virtualDims.h : 480}
                        aria-hidden="true"
                        style={
                          layoutMode === 'gaming_split'
                            ? { width: '100%', height: '100%' }
                            : { transform: 'scale(1.18)', filter: 'blur(32px) brightness(0.75)' }
                        }
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}

                  {/* Main Video Layer */}
                  <video
                    ref={videoRef}
                    src={`/api/clips/${clip.id}/video`}
                    playsInline
                    preload="auto"
                    onLoadedMetadata={(e) => {
                      setVideoSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
                      setReady(true)
                      drawBlurFrame()
                    }}
                    onLoadedData={drawBlurFrame}
                    onCanPlay={drawBlurFrame}
                    onTimeUpdate={handleTimeUpdate}
                    onPlay={() => setPlaying(true)}
                    onPause={() => {
                      setPlaying(false)
                      drawBlurFrame()
                    }}
                    onSeeking={() => {
                      isSeekingRef.current = true
                    }}
                    onSeeked={() => {
                      isSeekingRef.current = false
                      setIsBuffering(false)
                      drawBlurFrame()
                    }}
                    onWaiting={() => setIsBuffering(true)}
                    onStalled={() => setIsBuffering(true)}
                    onPlaying={() => {
                      isSeekingRef.current = false
                      setIsBuffering(false)
                      setPlaying(true)
                    }}
                    onError={() => {
                      setVideoError(true)
                      setIsBuffering(false)
                    }}
                    style={
                      layoutMode === 'gaming_split'
                        ? {
                            position: 'absolute',
                            inset: 0,
                            width: '100%',
                            height: '100%',
                            objectFit: 'contain',
                          }
                        : geom && !isBlur && geom.range > 0
                          ? {
                              position: 'absolute',
                              height: '100%',
                              width: `${geom.dispW}px`,
                              maxWidth: 'none',
                              left: `${-cropX * geom.range}px`,
                              top: 0,
                              objectFit: 'cover',
                            }
                          : {
                              width: '100%',
                              height: '100%',
                              objectFit: isBlur ? 'contain' : 'cover',
                            }
                    }
                    className={
                      layoutMode === 'gaming_split'
                        ? 'z-0 opacity-0 pointer-events-none'
                        : isBlur
                          ? 'relative z-10'
                          : 'relative'
                    }
                  />

                  {/* Indikator Buffering Halus */}
                  {isBuffering && !videoError && (
                    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-[2px]">
                      <div className="flex items-center gap-3 rounded-xl border border-zinc-700 bg-zinc-900/90 px-4 py-2 shadow-xl">
                        <span className="h-5 w-5 animate-spin rounded-full border-2 border-accent/40 border-t-accent" />
                        <span className="font-mono text-sm text-zinc-100">Memuat stream video…</span>
                      </div>
                    </div>
                  )}

                  {/* Magnetic Center Snap Guides */}
                  {draggingOverlay && snapGuide.x && (
                    <div className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-px -translate-x-1/2 bg-accent/80" />
                  )}
                  {draggingOverlay && snapGuide.y && (
                    <div className="pointer-events-none absolute inset-x-0 top-1/2 z-30 h-px -translate-y-1/2 bg-accent/80" />
                  )}

                  {/* Hook Banner Live Preview (Identik Style: Banner di FFmpeg) */}
                  {hookBanner.enabled && hookBanner.text && (
                    <TextOverlayBox
                      type="hook"
                      pos={hookPos}
                      onChangePos={setHookPos}
                      onReset={() => setHookPos(defaultHookPos())}
                      fontSize={hookFontSize}
                      onChangeFontSize={setHookFontSize}
                      maxWidthRatio={hookMaxWidth}
                      onChangeMaxWidthRatio={setHookMaxWidth}
                      color={hookColor}
                      onChangeColor={setHookColor}
                      virtualDims={virtualDims}
                      stageScale={stageScale}
                      isSelected={selectedOverlay === 'hook'}
                      onSelect={setSelectedOverlay}
                      onSnapGuide={setSnapGuide}
                    >
                      <span
                        style={{
                          fontFamily: getFontFamily(hookFont, "'Anton', sans-serif"),
                          fontWeight: 900,
fontSize: `${Math.round(hookFontSize * (virtualDims.w / 1080))}px`,
                           color: hookColor,
                          textTransform: 'uppercase',
                          textAlign: 'center',
                          lineHeight: 1.15,
                          letterSpacing: '0px',
                          maxWidth: '100%',
                          wordBreak: 'break-word',
                          paintOrder: 'stroke fill',
                          WebkitTextStroke: `${Math.round(4 * (virtualDims.w / 1080))}px #000000`,
                          textShadow: '0 0 4px #000, 2px 2px 4px rgba(0,0,0,0.85)',
                        }}
                      >
                        {hookBanner.text}
                      </span>
                    </TextOverlayBox>
                  )}

                  {/* Viral Subtitle Live Preview (Identik Style: Default di FFmpeg) */}
                  {activeViralSub && (
                    <TextOverlayBox
                      type="subtitle"
                      pos={subtitlePos}
                      onChangePos={setSubtitlePos}
                      onReset={() => setSubtitlePos(defaultSubtitlePos(subtitle.position))}
                      fontSize={subtitleFontSize}
                      onChangeFontSize={setSubtitleFontSize}
                      maxWidthRatio={subtitleMaxWidth}
                      onChangeMaxWidthRatio={setSubtitleMaxWidth}
                      color={subtitle.color}
                      onChangeColor={(color) => setSubtitle((prev) => ({ ...prev, color }))}
                      virtualDims={virtualDims}
                      stageScale={stageScale}
                      isSelected={selectedOverlay === 'subtitle'}
                      onSelect={setSelectedOverlay}
                      onSnapGuide={setSnapGuide}
                    >
                      <div
                        style={{
                          fontFamily: getFontFamily(subtitleFont, "'Montserrat ExtraBold', sans-serif"),
                          fontWeight: 800,
                          fontSize: `${subtitleVirtualFontSize}px`,
                          textAlign: 'center',
                          lineHeight: 1.15,
                          letterSpacing: '0px',
                          textTransform: 'uppercase',
                          maxWidth: '100%',
                          wordBreak: 'break-word',
                          paintOrder: 'stroke fill',
                          WebkitTextStroke: `${Math.round(6 * (virtualDims.w / 1080))}px #000000`,
                          textShadow: '0 0 4px #000, 2px 2px 4px rgba(0,0,0,0.85)',
                        }}
                      >
                        {activeViralSub.text.split(/\s+/).map((word, wIdx) => {
                          const clean = word.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
                          const isKeyword = (subtitle.highlight_keywords || [])
                            .map((k) => String(k).toUpperCase())
                            .includes(clean)
                          const wordHit = subtitle.karaoke && activeViralSub.words
                            ? activeViralSub.words.find(
                                (w) =>
                                  String(w.word || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() === clean &&
                                  activeViralSub.effectiveTime >= Number(w.start) &&
                                  activeViralSub.effectiveTime < Number(w.end),
                              )
                            : null
                          const isActiveKaraoke = Boolean(wordHit) || (subtitle.karaoke && !activeViralSub.words && isKeyword)
                          return (
                            <span
                              key={wIdx}
                              style={{
                                color: isActiveKaraoke || isKeyword ? subtitle.highlight_color : subtitle.color,
                                marginRight: '0.3em',
                              }}
                            >
                              {word}
                            </span>
                          )
                        })}
                      </div>
                    </TextOverlayBox>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* B. Timeline Multi-Cut Bawah (Tinggi h-44, Toolbar Ringkas & Ruler) */}
          <div className="h-auto min-h-44 shrink-0 border-t border-zinc-800 bg-zinc-950 p-2 sm:p-3 flex flex-col justify-between">
            {/* 1. Toolbar Ringkas Atas Timeline */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  className={`${BTN_PRIMARY} h-7 w-16 gap-1 text-[11px]`}
                >
                  {playing ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      Jeda
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Putar
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={splitAtPlayhead}
                  className={`${BTN_GHOST} h-7 gap-1 text-accent`}
                  title="Bagi video di posisi garis waktu (Shortcut: S)"
                >
                  <Scissors className="h-3 w-3" aria-hidden="true" />
                  Split (S)
                </button>
                <button
                  type="button"
                  onClick={deleteSelectedCut}
                  disabled={!selectedCutId}
                  className={`${BTN_GHOST} h-7 gap-1 text-fail`}
                  title="Hapus atau pulihkan segmen yang dipilih (Shortcut: Del)"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  {cuts.find((c) => c.id === selectedCutId)?.active === false ? 'Pulihkan' : 'Hapus'}
                </button>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={history.length === 0}
                  className={`${BTN_GHOST} h-7 gap-1`}
                  title="Batalkan perubahan terakhir (Shortcut: Ctrl+Z)"
                >
                  <Undo2 className="h-3 w-3" aria-hidden="true" />
                  Undo
                </button>
              </div>

              {/* Time Indicators */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 font-mono text-xs">
                <span className="text-zinc-100 font-semibold">{formatTime(currentTime)}</span>
                <span className="text-zinc-600">/</span>
                <span className="text-zinc-500">{formatTime(duration)}</span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-accent/15 text-accent border border-accent/40"
                  title="Total durasi yang akan diekspor"
                >
                  Durasi: {formatTime(totalOutputDuration)}
                </span>
              </div>
            </div>

            {/* 2. Interactive Timeline Tracks (Ruler, Video Segments with Trim Handles, Subtitle Track) */}
            <div
              ref={timelineTrackRef}
              onPointerDown={handleTimelinePointerDown}
              className="relative select-none cursor-pointer rounded-lg border border-zinc-800 bg-zinc-900/90 py-1 px-1 flex flex-col gap-1 overflow-hidden h-28"
            >
              {/* Ruler Bar */}
              <div className="relative h-4 w-full border-b border-zinc-800 text-[9px] font-mono text-zinc-500">
                {rulerTicks.map((t) => (
                  <div
                    key={t}
                    style={{ left: `${(t / duration) * 100}%` }}
                    className="absolute top-0 -translate-x-1/2 flex flex-col items-center pointer-events-none"
                  >
                    <span>{t}s</span>
                    <span className="h-1 w-px bg-zinc-700 mt-0.5" />
                  </div>
                ))}
              </div>

              {/* Video Track with Drag-to-Trim & Segment Selection */}
              <div className="relative h-14 w-full bg-zinc-950/60 rounded flex items-center">
                {cuts.map((c) => {
                  const leftPct = (c.start / duration) * 100
                  const widthPct = ((c.end - c.start) / duration) * 100
                  const isSelected = selectedCutId === c.id
                  const isCutActive = c.active !== false

                  return (
                    <div
                      key={c.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedCutId(c.id)
                        seekTo(c.start)
                      }}
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                      }}
                      className={`group absolute inset-y-1 rounded border flex items-center justify-between transition-colors overflow-hidden ${
                        !isCutActive
                          ? 'border-dashed border-fail/40 bg-fail/10 opacity-60'
                          : isSelected
                            ? 'border-accent bg-accent/30 shadow-[0_0_0_1.5px_#eaa33c]'
                            : 'border-accent/60 bg-accent/20 hover:bg-accent/25'
                      }`}
                    >
                      {/* Left Trim Handle */}
                      {isCutActive && (
                        <div
                          onPointerDown={(e) => handleTrimDrag(e, c.id, 'left')}
                          className="h-full w-2.5 cursor-ew-resize bg-accent/40 hover:bg-accent flex items-center justify-center shrink-0 z-10"
                          title="Tarik untuk trim awal"
                        >
                          <span className="h-3 w-0.5 bg-ink/70 rounded-full" />
                        </div>
                      )}

                      {/* Label Durasi & Status */}
                      <div className="flex-1 min-w-0 px-1 text-center font-mono text-[10px] font-bold truncate">
                        <span className={isCutActive ? 'text-accent' : 'text-fail line-through'}>
                          {formatTime(c.end - c.start)}
                        </span>
                        {!isCutActive && (
                          <span className="block text-[8px] text-fail uppercase">Dilewati</span>
                        )}
                      </div>

                      {/* Right Trim Handle */}
                      {isCutActive && (
                        <div
                          onPointerDown={(e) => handleTrimDrag(e, c.id, 'right')}
                          className="h-full w-2.5 cursor-ew-resize bg-accent/40 hover:bg-accent flex items-center justify-center shrink-0 z-10"
                          title="Tarik untuk trim akhir"
                        >
                          <span className="h-3 w-0.5 bg-ink/70 rounded-full" />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Subtitle Mini Track */}
              <div className="relative h-3 w-full bg-zinc-950/40 rounded overflow-hidden">
                {rows.map((r) => {
                  const s = Number(r.start)
                  const e = Number(r.end)
                  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null
                  const leftPct = (s / duration) * 100
                  const widthPct = ((e - s) / duration) * 100

                  return (
                    <div
                      key={r.id}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className="absolute inset-y-0.5 rounded-sm bg-accent/50 hover:bg-accent/80 transition"
                      title={r.text}
                    />
                  )
                })}
              </div>

              {/* Draggable Playhead Line with Tooltip */}
              <div
                style={{ left: `${(currentTime / duration) * 100}%` }}
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_white] z-30"
              >
                <div className="absolute -top-1 -left-1.5 h-3 w-3 bg-white rotate-45 rounded-xs" />
              </div>
            </div>
          </div>
        </div>

        {/* Panel Pengaturan: Bertumpuk di bawah stage pada mobile */}
        <aside className="w-full shrink-0 border-t border-zinc-800 bg-zinc-900/95 flex flex-col min-h-[520px] overflow-hidden lg:w-[390px] lg:h-full lg:border-l lg:border-t-0">
          {/* Tab Navigation Header */}
          <div className="grid grid-cols-3 gap-1 border-b border-zinc-800 p-2 bg-zinc-950/60 shrink-0">
            {[
              ['style', 'Gaya & Hook'],
              ['subtitle', 'Subtitle'],
              ['export', 'Export & Caption'],
            ].map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`rounded-lg py-2 text-xs font-medium transition ${
                  activeTab === tabId
                    ? 'bg-accent text-void font-bold shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Konten Tab Scrollable */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Tab 1: Gaya & Hook */}
            {activeTab === 'style' && (
              <div className="space-y-4">
                {/* Agent Notes Banner (Ringkas & Collapsible) */}
                {currentClip.edit_config_json?.agent_notes && (() => {
                  const notes = currentClip.edit_config_json.agent_notes
                  const isFallback = String(notes.framing_reason || '').toLowerCase().includes('fallback')

                  return (
                    <div
                      className={`rounded-lg border text-xs leading-relaxed overflow-hidden ${
                        isFallback
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-accent/30 bg-accent/5 text-zinc-200'
                      }`}
                    >
                      <div
                        onClick={() => setAgentNotesOpen((prev) => !prev)}
                        className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider font-bold p-2.5 cursor-pointer hover:bg-white/5 transition"
                      >
                        <span className={`inline-flex items-center gap-1.5 ${isFallback ? 'text-amber-400' : 'text-accent'}`}>
                          {isFallback ? (
                            <>
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              Auto-Editor (Fallback)
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                              Auto-Editor Decision
                            </>
                          )}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleRunAutoEditor()
                            }}
                            disabled={autoEditing}
                            className="underline text-[10px] hover:text-white"
                          >
                            {autoEditing ? 'Analisis…' : 'Coba Ulang'}
                          </button>
                          {agentNotesOpen ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </div>
                      </div>
                      {agentNotesOpen && (
                        <div className="p-2.5 pt-0 border-t border-white/5 space-y-1">
                          <p className="text-[11px] leading-snug">
                            <strong className="text-zinc-100">Framing:</strong> {notes.framing_reason}
                          </p>
                          <p className="text-[11px] leading-snug opacity-80">
                            <strong className="text-zinc-100">Pacing:</strong> {notes.pacing_reason}
                          </p>
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* Pilihan Rasio Aspek */}
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 mb-2 font-semibold">
                    Rasio Aspek Video
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      ['9:16', '9:16'],
                      ['1:1', '1:1'],
                      ['3:4', '3:4'],
                      ['16:9', '16:9'],
                    ].map(([val, label]) => {
                      const active = aspectRatio === val
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setAspectRatio(val)
                            setSaveState('idle')
                          }}
                          className={`rounded-lg py-2 text-center text-xs font-mono font-bold transition ${
                            active
                              ? 'border border-accent bg-accent/20 text-accent shadow-sm'
                              : 'border border-zinc-800 bg-zinc-950/50 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Mode Layout (Full Crop vs Blur Background) */}
                <div className="border-t border-zinc-800/80 pt-3">
                  <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 mb-2 font-semibold">
                    Mode Tata Letak
                  </p>
                   <div className="grid grid-cols-3 gap-2">
                     <button
                      type="button"
                      onClick={() => { setLayoutMode('full_crop'); setSaveState('idle'); }}
                      className={`rounded-lg border p-2 text-xs font-medium transition ${
                        layoutMode === 'full_crop'
                          ? 'border-accent bg-accent/15 text-accent font-bold'
                          : 'border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800'
                      }`}
                    >
                      Full Crop (Zoom)
                    </button>
                     <button
                       type="button"
                       onClick={() => { setLayoutMode('gaming_split'); setGaming((prev) => gamingWithDefaults(prev)); setAspectRatio('9:16'); setSaveState('idle'); }}
                       className={`rounded-lg border p-2 text-xs font-medium transition ${
                         layoutMode === 'gaming_split'
                           ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300 font-bold'
                           : 'border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800'
                       }`}
                     >
                       Gaming Split
                     </button>
                     <button
                       type="button"
                       onClick={() => { setLayoutMode('blur_bg'); setSaveState('idle'); }}
                      className={`rounded-lg border p-2 text-xs font-medium transition ${
                        layoutMode === 'blur_bg'
                          ? 'border-accent bg-accent/15 text-accent font-bold'
                          : 'border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800'
                      }`}
                    >
                      Blur Background
                    </button>
                  </div>
                </div>

                {layoutMode === 'gaming_split' && (
                  <div className="border-t border-emerald-500/20 pt-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="font-mono text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">Kontrol Gaming Layout</p>
                      <button
                        type="button"
                        onClick={() => setShowFacecamModal(true)}
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <Maximize2 className="h-3 w-3" /> Perbesar
                      </button>
                    </div>
                    <FacecamCropper
                      videoRef={videoRef}
                      videoSize={videoSize}
                      box={gaming.facecam_box}
                      onChange={updateFacecamBox}
                      aspectLock={facecamAspectLock}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      {[['0.03','0.62','Kiri Bawah'],['0.67','0.62','Kanan Bawah'],['0.03','0.05','Kiri Atas'],['0.67','0.05','Kanan Atas']].map(([x,y,label]) => (
                        <button key={label} type="button" onClick={() => { setGaming((p) => sanitizeGaming({ ...p, facecam_box: { ...p.facecam_box, x: Number(x), y: Number(y) } })); setSaveState('idle') }} className="rounded border border-zinc-800 bg-zinc-950/50 px-2 py-1.5 text-[10px] text-zinc-300 hover:border-emerald-400">{label}</button>
                      ))}
                    </div>
                    <div>
                      <span className="block font-mono text-[10px] text-zinc-400 mb-1">Kunci Rasio Kotak</span>
                      <div className="grid grid-cols-4 gap-1">
                        {[['free', 'Bebas'], ['16:9', '16:9'], ['4:3', '4:3'], ['1:1', '1:1']].map(([val, label]) => (
                          <button key={val} type="button" onClick={() => setFacecamAspectLock(val)} className={`rounded border py-1 text-[10px] ${facecamAspectLock === val ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300 font-semibold' : 'border-zinc-800 text-zinc-400'}`}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="block font-mono text-[10px] text-zinc-400 mb-1">Mode Isi Panel Facecam</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[['cover', 'Penuh (Cover)'], ['contain', 'Utuh (Contain)']].map(([val, label]) => (
                          <button key={val} type="button" onClick={() => { setGaming((p) => ({ ...p, facecam_fit: val })); setSaveState('idle') }} className={`rounded border py-1.5 text-[10px] ${gaming.facecam_fit === val ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300 font-semibold' : 'border-zinc-800 text-zinc-400'}`}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-[10px] text-zinc-400">Input Presisi (%)</span>
                        <button type="button" onClick={() => { setGaming((p) => sanitizeGaming({ ...p, facecam_box: { ...DEFAULT_GAMING.facecam_box } })); setSaveState('idle') }} className="text-[10px] text-zinc-400 hover:text-emerald-300">Reset Default</button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[['x', 'X'], ['y', 'Y'], ['w', 'W'], ['h', 'H']].map(([key, label]) => (
                          <label key={key} className="block font-mono text-[9px] text-zinc-500">
                            {label}
                            <input
                              type="number"
                              min={key === 'w' || key === 'h' ? 4 : 0}
                              max={100}
                              step={1}
                              value={Math.round((gaming.facecam_box[key] ?? 0) * 100)}
                              onChange={(e) => updateFacecamBoxPct(key, e.target.value)}
                              className="mt-0.5 w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] text-zinc-200 focus:border-emerald-400 focus:outline-none"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[['top', 'Atas'], ['bottom', 'Bawah'], ['left', 'Kiri'], ['right', 'Kanan']].map(([pos, label]) => <button key={pos} type="button" onClick={() => { setGaming((p) => ({ ...p, facecam_position: pos })); setSaveState('idle') }} className={`rounded border py-1.5 text-[10px] ${gaming.facecam_position === pos ? 'border-emerald-400 text-emerald-300' : 'border-zinc-800 text-zinc-400'}`}>{label}</button>)}
                    </div>
                    <div className="flex items-center justify-end">
                      <button type="button" onClick={() => { setGaming((p) => ({ ...p, facecam_focus: { x: 0.5, y: 0.5, zoom: 1.0 } })); setSaveState('idle') }} className="rounded border border-zinc-800 px-2 py-1 text-[10px] text-zinc-400 hover:border-emerald-400">Reset Fokus</button>
                    </div>
                    <label className="block font-mono text-[10px] text-zinc-400">Zoom Facecam: {gaming.facecam_focus.zoom.toFixed(2)}x
                      <input type="range" min="1" max="2.5" step="0.05" value={gaming.facecam_focus.zoom} onChange={(e) => { setGaming((p) => ({ ...p, facecam_focus: { ...p.facecam_focus, zoom: Number(e.target.value) } })); setSaveState('idle') }} className="mt-1 w-full accent-emerald-400" />
                    </label>
                    <label className="block font-mono text-[10px] text-zinc-400">Porsi Facecam: {Math.round(gaming.split_ratio * 100)}%
                      <input type="range" min="0.15" max="0.70" step="0.01" value={gaming.split_ratio} onChange={(e) => { setGaming((p) => ({ ...p, split_ratio: Number(e.target.value) })); setSaveState('idle') }} className="mt-1 w-full accent-emerald-400" />
                    </label>
                    <label className="block font-mono text-[10px] text-zinc-400">Zoom Gameplay: {gaming.gameplay_focus.zoom.toFixed(1)}x
                      <input type="range" min="1" max="2.5" step="0.05" value={gaming.gameplay_focus.zoom} onChange={(e) => { setGaming((p) => ({ ...p, gameplay_focus: { ...p.gameplay_focus, zoom: Number(e.target.value) } })); setSaveState('idle') }} className="mt-1 w-full accent-emerald-400" />
                    </label>
                    <label className="block font-mono text-[10px] text-zinc-400">Fokus Gameplay
                      <input type="range" min="0" max="1" step="0.01" value={gaming.gameplay_focus.x} onChange={(e) => { setGaming((p) => ({ ...p, gameplay_focus: { ...p.gameplay_focus, x: Number(e.target.value) } })); setSaveState('idle') }} className="mt-1 w-full accent-emerald-400" />
                    </label>
                  </div>
                )}

                {/* Hook Banner Input & Font 2 Kolom */}
                <div className="border-t border-zinc-800/80 pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                      Hook Banner Teks
                    </p>
                    <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hookBanner.enabled}
                        onChange={(e) => {
                          setHookBanner((prev) => ({ ...prev, enabled: e.target.checked }))
                          setSaveState('idle')
                        }}
                        className="rounded border-zinc-700"
                        style={{ accentColor: '#eaa33c' }}
                      />
                      Tampilkan
                    </label>
                  </div>
                  {hookBanner.enabled && (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={hookBanner.text}
                        onChange={(e) => {
                          setHookBanner((prev) => ({ ...prev, text: e.target.value.toUpperCase() }))
                          setSaveState('idle')
                        }}
                        placeholder="BANNER HOOK ATAS..."
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-bold font-sans text-zinc-100 focus:border-accent focus:outline-none"
                      />

                      <div>
                        <span className="block font-mono text-[10px] text-zinc-400 mb-1.5 uppercase tracking-wider font-semibold">
                          Font Hook Banner (2 Kolom)
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {FONT_OPTIONS.map((f) => {
                            const active = hookFont === f.key
                            return (
                              <button
                                key={f.key}
                                type="button"
                                onClick={() => {
                                  setHookFont(f.key)
                                  setSaveState('idle')
                                }}
                                style={{ fontFamily: f.family }}
                                className={`rounded-lg py-2 px-2.5 text-center text-xs truncate transition ${
                                  active
                                    ? 'border border-accent bg-accent/20 text-accent font-bold'
                                    : 'border border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800'
                                }`}
                              >
                                {f.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                      <OverlayPositionInputs
                        label="Posisi Hook Banner"
                        pos={hookPos}
                        onChange={(next) => { setHookPos(resolveOverlayPos(next, defaultHookPos())); setSaveState('idle') }}
                        onReset={() => { setHookPos(defaultHookPos()); setSaveState('idle') }}
                        resetLabel="Reset Posisi Hook"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Subtitle */}
            {activeTab === 'subtitle' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                    Pengaturan Subtitle
                  </p>
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={subtitle.enabled}
                      onChange={(e) => {
                        setSubtitle((prev) => ({ ...prev, enabled: e.target.checked }))
                        setSaveState('idle')
                      }}
                      className="rounded border-zinc-700"
                      style={{ accentColor: '#eaa33c' }}
                    />
                    Aktif
                  </label>
                </div>

                {subtitle.enabled && (
                  <>
                    {/* Pilihan Font Subtitle (2 Kolom) */}
                    <div>
                      <span className="block font-mono text-[10px] text-zinc-400 mb-1.5 uppercase tracking-wider font-semibold">
                        Font Subtitle (2 Kolom)
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {FONT_OPTIONS.map((f) => {
                          const active = subtitleFont === f.key
                          return (
                            <button
                              key={f.key}
                              type="button"
                              onClick={() => {
                                setSubtitleFont(f.key)
                                setSaveState('idle')
                              }}
                              style={{ fontFamily: f.family }}
                              className={`rounded-lg py-2 px-2.5 text-center text-xs truncate transition ${
                                active
                                  ? 'border border-accent bg-accent/20 text-accent font-bold'
                                  : 'border border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800'
                              }`}
                            >
                              {f.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Posisi Subtitle (Atas, Tengah, Bawah) */}
                    <div className="border-t border-zinc-800/80 pt-3">
                      <span className="block font-mono text-[10px] text-zinc-400 mb-1.5 uppercase tracking-wider font-semibold">
                        Posisi Subtitle
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          ['top', 'Atas'],
                          ['middle', 'Tengah'],
                          ['bottom', 'Bawah'],
                          ['seam', 'Garis Tengah (Seam)'],
                        ].map(([val, label]) => {
                          const active = subtitle.position === val
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() => {
                                 setSubtitle((p) => ({ ...p, position: val }))
                                 if (val !== 'seam') setSubtitlePos(defaultSubtitlePos(val))
                                 setSaveState('idle')
                              }}
                              className={`rounded-md py-1.5 text-xs font-medium transition ${
                                active
                                  ? 'border border-accent bg-accent/15 text-accent font-bold'
                                  : 'border border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800'
                              }`}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                      <OverlayPositionInputs
                        label="Posisi Presisi Subtitle"
                        pos={subtitlePos}
                        onChange={(next) => { setSubtitlePos(resolveOverlayPos(next)); setSaveState('idle') }}
                        onReset={() => { setSubtitlePos({ x: 0.5, y: 0.82 }); setSaveState('idle') }}
                        resetLabel="Reset Tengah"
                      />
                    </div>

                    {/* Ukuran Font Subtitle (Presets + Slider 32..96) */}
                    <div className="border-t border-zinc-800/80 pt-3">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">
                          Ukuran Font ({subtitleFontSize}px)
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 mb-2">
                        {[
                          [44, 'Kecil'],
                          [64, 'Sedang'],
                          [78, 'Besar'],
                          [92, 'Jumbo'],
                        ].map(([size, label]) => {
                          const active = subtitleFontSize === size
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() => {
                                setSubtitleFontSize(size)
                                setSaveState('idle')
                              }}
                              className={`rounded py-1 text-[11px] font-mono transition ${
                                active
                                  ? 'border border-accent bg-accent/20 text-accent font-bold'
                                  : 'border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-100'
                              }`}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                      <input
                        type="range"
                        min="32"
                        max="96"
                        step="2"
                        value={subtitleFontSize}
                        onChange={(e) => {
                          setSubtitleFontSize(Number(e.target.value))
                          setSaveState('idle')
                        }}
                        className="w-full accent-accent"
                      />
                    </div>

                    {/* Sync Subtitle Offset (-2.0s s/d +2.0s) */}
                    <div className="border-t border-zinc-800/80 pt-3">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">
                          Sync Subtitle (Offset)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSubtitle((p) => ({ ...p, offset_sec: 0 }))
                            setSaveState('idle')
                          }}
                          className="text-[10px] font-mono text-accent hover:underline"
                        >
                          Reset (0.0s)
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min="-2"
                          max="2"
                          step="0.05"
                          value={subtitle.offset_sec ?? 0}
                          onChange={(e) => {
                            const val = round2(Number(e.target.value))
                            setSubtitle((p) => ({ ...p, offset_sec: val }))
                            setSaveState('idle')
                          }}
                          className="flex-1 accent-accent"
                        />
                        <span className="font-mono text-xs text-zinc-100 w-14 text-right">
                          {(subtitle.offset_sec ?? 0) > 0 ? `+${(subtitle.offset_sec ?? 0).toFixed(2)}s` : `${(subtitle.offset_sec ?? 0).toFixed(2)}s`}
                        </span>
                      </div>
                    </div>

                    {/* Karaoke Mode */}
                    <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3">
                      <div>
                        <span className="font-mono text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">
                          Karaoke Highlight
                        </span>
                        {subtitle.karaoke && !rows.some((r) => Array.isArray(r.words) && r.words.length > 0) && (
                          <span className="ml-2 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
                            Cue fallback
                          </span>
                        )}
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(subtitle.karaoke)}
                          onChange={(e) => {
                            setSubtitle((p) => ({ ...p, karaoke: e.target.checked }))
                            setSaveState('idle')
                          }}
                          className="rounded border-zinc-700"
                          style={{ accentColor: '#eaa33c' }}
                        />
                        Aktif
                      </label>
                    </div>

                    {/* BGM Latar */}
                    <div className="border-t border-zinc-800/80 pt-3 space-y-2">
                      <span className="block font-mono text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">
                        Musik Latar (BGM)
                      </span>
                      <select
                        value={bgm.id || ''}
                        onChange={(e) => {
                          setBgm((p) => ({ ...p, id: e.target.value }))
                          setSaveState('idle')
                        }}
                        className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-accent"
                      >
                        <option value="">Tanpa BGM</option>
                        {bgmCatalog.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name || item.title || item.id}
                          </option>
                        ))}
                      </select>
                      {bgm.id && (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-zinc-400 w-12">Vol</span>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={bgm.volume ?? 0.35}
                            onChange={(e) => {
                              setBgm((p) => ({ ...p, volume: round2(Number(e.target.value)) }))
                              setSaveState('idle')
                            }}
                            className="flex-1 accent-accent"
                          />
                          <span className="font-mono text-xs text-zinc-200 w-10 text-right">
                            {Math.round((bgm.volume ?? 0.35) * 100)}%
                          </span>
                        </div>
                      )}
                      {bgm.id && (
                        <audio
                          ref={bgmRef}
                          src={`/api/bgm/${encodeURIComponent(bgm.id)}`}
                          loop
                          preload="auto"
                          className="hidden"
                        />
                      )}
                    </div>

                    {/* Warna Subtitle */}
                    <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-3">
                      <div>
                        <span className="block font-mono text-[10px] text-zinc-400 mb-1 font-semibold">Warna Teks</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={subtitle.color}
                            onChange={(e) => {
                              setSubtitle((p) => ({ ...p, color: e.target.value.toUpperCase() }))
                              setSaveState('idle')
                            }}
                            className="h-7 w-9 rounded cursor-pointer border border-zinc-700 bg-zinc-950"
                          />
                          <span className="font-mono text-xs text-zinc-300">{subtitle.color}</span>
                        </div>
                      </div>
                      <div>
                        <span className="block font-mono text-[10px] text-zinc-400 mb-1 font-semibold">Warna Highlight</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={subtitle.highlight_color}
                            onChange={(e) => {
                              setSubtitle((p) => ({ ...p, highlight_color: e.target.value.toUpperCase() }))
                              setSaveState('idle')
                            }}
                            className="h-7 w-9 rounded cursor-pointer border border-zinc-700 bg-zinc-950"
                          />
                          <span className="font-mono text-xs text-zinc-300">{subtitle.highlight_color}</span>
                        </div>
                      </div>
                    </div>

                    {/* Daftar Baris Subtitle Editable (Klik to Seek & Edit Teks) */}
                    <div className="border-t border-zinc-800/80 pt-3">
                      <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 mb-2 font-semibold">
                        Edit Cue ({rows.length} Baris)
                      </p>
                      <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                        {rows.map((r) => {
                          const s = Number(r.start)
                          const e = Number(r.end)
                          const effectiveTime = currentTime - (Number(subtitle.offset_sec) || 0)
                          const isActiveRow = effectiveTime >= s && effectiveTime < e

                          return (
                            <div
                              key={r.id}
                              className={`flex items-center gap-2 rounded-lg border p-1.5 transition ${
                                isActiveRow
                                  ? 'border-accent bg-accent/15'
                                  : 'border-zinc-800 bg-zinc-950/50 hover:border-zinc-700'
                              }`}
                            >
                              {/* Tombol Waktu (Klik to Seek) */}
                              <button
                                type="button"
                                onClick={() => seekTo(s)}
                                className="shrink-0 rounded bg-zinc-800 px-1.5 py-1 font-mono text-[10px] text-accent hover:bg-accent hover:text-void font-bold transition"
                                title="Lompat ke detik ini"
                              >
                                {formatTime(s)}
                              </button>

                              {/* Input Teks Langsung */}
                              <input
                                type="text"
                                value={r.text}
                                onChange={(e) => updateRowText(r.id, e.target.value)}
                                placeholder="Teks subtitle..."
                                className="flex-1 min-w-0 bg-transparent text-xs text-zinc-100 outline-none border-b border-transparent focus:border-accent font-sans"
                              />
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Tab 3: Export & Caption */}
            {activeTab === 'export' && (
              <div className="space-y-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 mb-2 font-semibold">
                    Ringkasan Render Final
                  </p>
                  <div className="space-y-1.5 text-xs text-zinc-400 font-mono rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                    <div className="flex justify-between">
                      <span>Format</span>
                      <span className="text-zinc-100">MP4 (H.264 + AAC)</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Rasio Aspek</span>
                      <span className="text-accent font-bold">{aspectRatio}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Tata Letak</span>
                      <span className="text-zinc-100">{isBlur ? 'Blur Background' : 'Full Crop'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Audio Target</span>
                      <span className="text-zinc-100">-14 LUFS Broadcast</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Total Durasi</span>
                      <span className="text-accent font-bold">
                        {formatTime(totalOutputDuration)}
                      </span>
                    </div>
                  </div>
                </div>

                {renderJob && (renderJob.status === 'queued' || renderJob.status === 'rendering') ? (
                  <div className="rounded-lg border border-accent/30 bg-accent/5 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-accent font-medium">
                        {renderJob.status === 'queued' ? 'Menunggu antrean...' : 'Sedang merender video...'}
                      </span>
                      <span className="font-mono text-zinc-100 font-bold">{renderJob.progress_percent}%</span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-950">
                      <div
                        className="h-full bg-accent transition-[width] duration-300"
                        style={{ width: `${renderJob.progress_percent}%` }}
                      />
                    </div>
                  </div>
                ) : renderJob?.status === 'done' ? (
                  <div className="space-y-2">
                    <a
                      href={`/api/render-jobs/${renderJob.id}/download`}
                      download
                      className={`${BTN_PRIMARY} w-full gap-1.5 py-2.5 text-center text-sm font-bold shadow-md`}
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      Unduh Video Final (.MP4)
                    </a>
                    <button
                      type="button"
                      onClick={handleRender}
                      className={`${BTN_GHOST} w-full`}
                    >
                      Render Ulang
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleRender}
                    disabled={renderBusy}
                    className={`${BTN_PRIMARY} w-full py-2.5 text-sm font-bold shadow-md`}
                  >
                    {renderBusy ? 'Memulai Render…' : 'Mulai Render Video Final'}
                  </button>
                )}

                {renderError && (
                  <p role="alert" className="text-xs text-fail">
                    {renderError}
                  </p>
                )}

                {/* Panel Rekomendasi Caption (Gen Z + 3 Hashtag) */}
                <div className="border-t border-zinc-800/80 pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                      Caption Medsos (Gen Z + 3 Tags)
                    </p>
                    <button
                      type="button"
                      onClick={handleRegenerateCaption}
                      disabled={regeneratingCaption}
                      className="text-[10px] font-mono text-accent hover:underline flex items-center gap-1"
                    >
                      {regeneratingCaption ? (
                        <span className="h-2.5 w-2.5 animate-spin rounded-full border border-accent/40 border-t-accent" />
                      ) : (
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{regeneratingCaption ? 'Membuat…' : 'Buat Ulang'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={caption}
                    onChange={(e) => {
                      setCaption(e.target.value)
                      setCaptionError(null)
                      setSaveState('idle')
                    }}
                    placeholder="Caption media sosial otomatis..."
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-sans text-zinc-100 focus:border-accent focus:outline-none resize-none leading-relaxed"
                  />
                  {captionError && (
                    <p role="alert" className="mt-1.5 text-[11px] text-fail leading-snug">
                      {captionError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyCaption}
                    disabled={!caption}
                    className={`${BTN_GHOST} w-full mt-2 text-xs font-medium flex items-center justify-center gap-1.5`}
                  >
                    {captionCopied ? (
                      <span className="inline-flex items-center gap-1.5 text-ok font-bold">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Tersalin ke Clipboard!
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Salin Caption
                      </span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {showFacecamModal && layoutMode === 'gaming_split' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-4xl rounded-xl border border-zinc-700 bg-zinc-900 p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-mono text-xs uppercase tracking-wider text-emerald-300 font-semibold">
                Cropper Facecam Presisi
              </p>
              <button
                type="button"
                onClick={() => setShowFacecamModal(false)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <FacecamCropper
              videoRef={videoRef}
              videoSize={videoSize}
              box={gaming.facecam_box}
              onChange={updateFacecamBox}
              aspectLock={facecamAspectLock}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <button
                  type="button"
                  onClick={togglePlay}
                  className={`${BTN_GHOST} px-2.5`}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.05}
                  value={currentTime}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="flex-1 accent-emerald-400"
                />
                <span className="font-mono text-[11px] text-zinc-400 w-12 text-right">
                  {currentTime.toFixed(1)}s
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowFacecamModal(false)}
                className="rounded-lg bg-emerald-400 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-300"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
