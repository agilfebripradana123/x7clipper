import { Component, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Clock3, FileText, Gamepad2, Link, ListFilter, Mic2, PlaySquare, RefreshCw, Search, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { createProject, getProject, uploadProject, getProjects, deleteProject } from './api'
import StatusTracker from './components/StatusTracker'
import ClipList from './components/ClipList'
import Editor from './components/Editor'
import DarkGradientBg from './components/ui/DarkGradientBg'

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-panel/80 p-8 text-center shadow-xl backdrop-blur-md">
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-full border border-fail/40 bg-fail/10 text-fail">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="font-display text-lg font-semibold text-ink">Terjadi kesalahan pada Editor</h3>
          <p className="mt-2 max-w-md text-sm text-muted">
            {this.state.error?.message || 'Terjadi error runtime yang tidak terduga saat memuat editor klip.'}
          </p>
          <div className="mt-6 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null })
                this.props.onReset?.()
              }}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-line bg-panel px-4 text-xs font-medium text-ink hover:bg-panel-2"
            >
              Kembali ke Daftar
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-xs font-bold text-void hover:bg-accent-2"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

const BTN =
  'inline-flex h-11 items-center justify-center rounded-lg px-5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40'
const BTN_PRIMARY = `${BTN} bg-accent text-void hover:bg-accent-2`
const BTN_GHOST = `${BTN} border border-line text-ink hover:border-line-2 hover:bg-panel-2`

const STATUS_LABEL = {
  queued: 'Menunggu antrean',
  extracting: 'Mengambil transkrip',
  analyzing: 'Menganalisis momen',
  ready: 'Selesai',
  failed: 'Gagal',
}

const ACTIVE = ['queued', 'extracting', 'analyzing']

function shouldKeepPolling(project) {
  if (!project || project.status === 'failed') return false
  if (project.status === 'ready') {
    return (project.clips || []).some((c) => c.prepare_status === 'preparing')
  }
  return true
}

function formatDuration(sec) {
  if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return null
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

function parseUrlRoute() {
  const path = window.location.pathname
  const matchClip = path.match(/^\/projects\/(\d+)\/clips\/(\d+)$/)
  if (matchClip) {
    return { projectId: Number(matchClip[1]), clipId: Number(matchClip[2]) }
  }
  const matchProject = path.match(/^\/projects\/(\d+)$/)
  if (matchProject) {
    return { projectId: Number(matchProject[1]), clipId: null }
  }
  return { projectId: null, clipId: null }
}

function setUrlRoute(projectId, clipId) {
  let target = '/'
  if (projectId != null && clipId != null) {
    target = `/projects/${projectId}/clips/${clipId}`
  } else if (projectId != null) {
    target = `/projects/${projectId}`
  }
  if (window.location.pathname !== target) {
    window.history.pushState({}, '', target)
  }
}

function LinkIcon() {
  return <Link className="h-4 w-4" aria-hidden="true" />
}

function UploadIcon() {
  return <Upload className="h-4 w-4" aria-hidden="true" />
}

function VideoFileIcon() {
  return <PlaySquare className="h-4 w-4" aria-hidden="true" />
}

function SubtitleFileIcon() {
  return <FileText className="h-4 w-4" aria-hidden="true" />
}

function ErrorBox({ title, message }) {
  return (
    <div className="rounded-lg border border-fail/30 bg-fail/5 p-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fail">{title}</p>
      <p className="mt-1.5 text-sm text-ink/90">{message}</p>
    </div>
  )
}

export default function App() {
  const [sourceMode, setSourceMode] = useState('youtube') // 'youtube' | 'upload'
  const [contentMode, setContentMode] = useState('regular') // 'regular' | 'gaming'
  const [url, setUrl] = useState('')
  const [videoFile, setVideoFile] = useState(null)
  const [subtitleFile, setSubtitleFile] = useState(null)
  const [creating, setCreating] = useState(false)
  const [fieldError, setFieldError] = useState(null)
  const [uploadErrors, setUploadErrors] = useState({})
  const [fatalError, setFatalError] = useState(null)
  const [project, setProject] = useState(null)
  const [editingClipId, setEditingClipId] = useState(null)
  const [historyList, setHistoryList] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historySearch, setHistorySearch] = useState('')
  const [historyStatusFilter, setHistoryStatusFilter] = useState('all') // 'all' | 'ready' | 'active' | 'failed'
  const [historySort, setHistorySort] = useState('newest') // 'newest' | 'oldest' | 'title'
  const [historyPage, setHistoryPage] = useState(1)
  const HISTORY_PAGE_SIZE = 10

  const videoInputRef = useRef(null)
  const subtitleInputRef = useRef(null)

  const loadHistory = async () => {
    setHistoryLoading(true)
    try {
      const data = await getProjects()
      setHistoryList(data || [])
    } catch {
      /* ignore */
    } finally {
      setHistoryLoading(false)
    }
  }

  // Initial load: parse route and history
  useEffect(() => {
    loadHistory()

    const route = parseUrlRoute()
    if (route.projectId) {
      getProject(route.projectId)
        .then((data) => {
          setProject(data)
          if (route.clipId) setEditingClipId(route.clipId)
        })
        .catch(() => {
          setUrlRoute(null, null)
        })
    }

    const onPopState = () => {
      const current = parseUrlRoute()
      if (current.projectId) {
        getProject(current.projectId)
          .then((data) => {
            setProject(data)
            setEditingClipId(current.clipId)
          })
          .catch(() => {
            setProject(null)
            setEditingClipId(null)
          })
      } else {
        setProject(null)
        setEditingClipId(null)
      }
    }

    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // Sync URL when state changes
  useEffect(() => {
    if (project) {
      setUrlRoute(project.id, editingClipId)
    } else {
      setUrlRoute(null, null)
    }
  }, [project?.id, editingClipId])

  const anyPreparing = project?.clips?.some((c) => c.prepare_status === 'preparing') ?? false

  useEffect(() => {
    if (!project?.id) return
    if (!shouldKeepPolling(project)) return

    let cancelled = false
    let timer
    const id = project.id

    const tick = async () => {
      try {
        const data = await getProject(id)
        if (cancelled) return
        setProject(data)
        if (shouldKeepPolling(data)) {
          timer = setTimeout(tick, 2000)
        } else {
          loadHistory()
        }
      } catch (err) {
        if (!cancelled) setFatalError(err?.message || 'Gagal memuat status.')
      }
    }

    timer = setTimeout(tick, 2000)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [project?.id, project?.status, anyPreparing])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (creating) return

    const value = url.trim()
    if (!value) {
      setFieldError('Tempel tautan YouTube dulu.')
      return
    }

    setFieldError(null)
    setFatalError(null)
    setCreating(true)
    try {
      const data = await createProject(value, contentMode, 'auto')
      setProject(data)
      loadHistory()
    } catch (err) {
      setFieldError(err?.body?.errors?.youtube_url?.[0] || err?.message || 'Gagal memulai analisis.')
    } finally {
      setCreating(false)
    }
  }

  const handleUploadSubmit = async (e) => {
    e.preventDefault()
    if (creating) return

    const errs = {}
    if (!videoFile) errs.video = 'Pilih berkas video (MP4, MOV, atau M4V).'
    if (!subtitleFile) errs.subtitle = 'Pilih berkas subtitle (VTT atau SRT).'

    if (Object.keys(errs).length > 0) {
      setUploadErrors(errs)
      return
    }

    setUploadErrors({})
    setFatalError(null)
    setCreating(true)
    try {
      const data = await uploadProject({ videoFile, subtitleFile })
      setProject(data)
      loadHistory()
    } catch (err) {
      const serverErrs = err?.body?.errors || {}
      if (Object.keys(serverErrs).length > 0) {
        setUploadErrors({
          video: serverErrs.video?.[0],
          subtitle: serverErrs.subtitle?.[0],
          general: err?.body?.message,
        })
      } else {
        setUploadErrors({ general: err?.body?.message || err?.message || 'Gagal mengunggah berkas.' })
      }
    } finally {
      setCreating(false)
    }
  }

  const handleDeleteHistory = async (e, id) => {
    e.stopPropagation()
    if (!confirm('Yakin ingin menghapus riwayat proyek ini?')) return
    try {
      await deleteProject(id)
      if (project?.id === id) {
        reset()
      }
      loadHistory()
    } catch {
      alert('Gagal menghapus proyek.')
    }
  }

  const reset = () => {
    setProject(null)
    setUrl('')
    setVideoFile(null)
    setSubtitleFile(null)
    if (videoInputRef.current) videoInputRef.current.value = ''
    if (subtitleInputRef.current) subtitleInputRef.current.value = ''
    setFieldError(null)
    setUploadErrors({})
    setFatalError(null)
    setCreating(false)
    setEditingClipId(null)
    setUrlRoute(null, null)
  }

  const historyItems = historyList
    .filter((item) => {
      const query = historySearch.trim().toLowerCase()
      const searchable = `${item.video_title || ''} ${item.youtube_url || ''}`.toLowerCase()
      const matchesSearch = !query || searchable.includes(query)
      const matchesStatus =
        historyStatusFilter === 'all' ||
        (historyStatusFilter === 'active' ? ACTIVE.includes(item.status) : item.status === historyStatusFilter)
      return matchesSearch && matchesStatus
    })
    .sort((a, b) => {
      if (historySort === 'title') {
        return (a.video_title || a.youtube_url || `Proyek #${a.id}`).localeCompare(
          b.video_title || b.youtube_url || `Proyek #${b.id}`,
          'id',
          { sensitivity: 'base' },
        )
      }
      const aDate = new Date(a.created_at).getTime() || 0
      const bDate = new Date(b.created_at).getTime() || 0
      return historySort === 'oldest' ? aDate - bDate : bDate - aDate
    })
  const historyPageCount = Math.max(1, Math.ceil(historyItems.length / HISTORY_PAGE_SIZE))
  const activeHistoryPage = Math.min(Math.max(1, historyPage), historyPageCount)
  const visibleHistory = historyItems.slice(
    (activeHistoryPage - 1) * HISTORY_PAGE_SIZE,
    activeHistoryPage * HISTORY_PAGE_SIZE,
  )

  useEffect(() => {
    setHistoryPage(1)
  }, [historySearch, historyStatusFilter, historySort])

  const editingClip =
    editingClipId != null ? project?.clips?.find((clip) => clip.id === editingClipId) ?? null : null

  const refresh = async () => {
    if (!project) return
    try {
      const data = await getProject(project.id)
      setProject(data)
    } catch (err) {
      setFatalError(err?.message || 'Gagal memuat status.')
    }
  }

  const status = project?.status
  const isActive = ACTIVE.includes(status)
  const duration = formatDuration(project?.duration_sec)
  const clipCount = project?.clips?.length ?? 0
  const heading =
    project?.video_title ||
    (status === 'queued'
      ? 'Menunggu antrean'
      : status === 'failed'
        ? 'Pemrosesan gagal'
        : status === 'ready'
          ? 'Video selesai diproses'
          : 'Memproses video…')

  const dotClass = isActive ? 'bg-accent' : status === 'ready' ? 'bg-ok' : 'bg-fail'
  const readoutClass = isActive ? 'text-muted' : status === 'ready' ? 'text-ok' : 'text-fail'

  const content = (
    <>
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <button
          type="button"
          onClick={reset}
          className="flex items-center gap-2.5 text-left focus:outline-none"
        >
          <span className="grid h-7 w-7 place-items-center rounded-md border border-accent/50 bg-accent/10 font-mono text-[11px] font-medium text-accent">
            X7
          </span>
          <span className="font-display text-[15px] font-semibold tracking-tight text-ink">Clipper</span>
        </button>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Lokal · Beta</span>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-16 pt-10 sm:px-8 sm:pt-16">
        {editingClip ? (
          <ErrorBoundary onReset={() => setEditingClipId(null)}>
            <Editor key={editingClip.id} clip={editingClip} onBack={() => setEditingClipId(null)} />
          </ErrorBoundary>
        ) : (
          <>
        <div className="max-w-2xl">
          <div
            className="rise inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-accent"
            style={{ animationDelay: '0.05s' }}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            AI Video Clipper
          </div>
          <h1
            className="rise mt-4 font-display text-[clamp(2rem,6vw,3.4rem)] font-semibold leading-[1.04] tracking-[-0.02em] text-ink"
            style={{ animationDelay: '0.12s' }}
          >
            Ubah video panjang jadi <span className="text-accent">klip pendek</span>.
          </h1>
          <p
            className="rise mt-4 max-w-xl text-[15px] leading-relaxed text-muted sm:text-base"
            style={{ animationDelay: '0.2s' }}
          >
            Tempel link YouTube atau upload video lokal. AI langsung pilihkan momen paling menarik dan siapkan klipnya.
          </p>
        </div>

        <div className="mt-8 max-w-3xl">
          {!project ? (
            <div className="rise" style={{ animationDelay: '0.28s' }}>
              {/* Tab Selector */}
              <div
                role="tablist"
                aria-label="Sumber masukan video"
                className="mb-3 inline-grid w-full grid-cols-2 gap-1.5 rounded-xl border border-line bg-panel/60 p-1 sm:w-auto sm:min-w-[340px]"
              >
                <button
                  type="button"
                  role="tab"
                  id="tab-youtube"
                  aria-selected={sourceMode === 'youtube'}
                  aria-controls="panel-youtube"
                  onClick={() => {
                    setSourceMode('youtube')
                    setFieldError(null)
                    setUploadErrors({})
                  }}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 font-mono text-xs transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    sourceMode === 'youtube'
                      ? 'bg-accent/15 font-medium text-accent shadow-sm'
                      : 'text-muted hover:bg-panel-2 hover:text-ink'
                  }`}
                >
                  <LinkIcon />
                  Link YouTube
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-upload"
                  aria-selected={sourceMode === 'upload'}
                  aria-controls="panel-upload"
                  onClick={() => {
                    setSourceMode('upload')
                    setFieldError(null)
                    setUploadErrors({})
                  }}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 font-mono text-xs transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    sourceMode === 'upload'
                      ? 'bg-accent/15 font-medium text-accent shadow-sm'
                      : 'text-muted hover:bg-panel-2 hover:text-ink'
                  }`}
                >
                  <UploadIcon />
                  Upload Lokal
                </button>
              </div>

              {sourceMode === 'youtube' ? (
                <form
                  id="panel-youtube"
                  role="tabpanel"
                  aria-labelledby="tab-youtube"
                  onSubmit={handleSubmit}
                  noValidate
                >
                  <div className="space-y-4 rounded-2xl border border-line bg-panel/75 p-4 shadow-2xl backdrop-blur-sm sm:p-5">
                    <div>
                      <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
                        1. Pilih Mode Konten
                      </p>
                      <div role="radiogroup" aria-label="Mode konten" className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={contentMode === 'regular'}
                          onClick={() => setContentMode('regular')}
                          disabled={creating}
                          className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                            contentMode === 'regular'
                              ? 'border-accent/50 bg-accent/10'
                              : 'border-line bg-void/40 hover:border-line-2 hover:bg-panel-2/60'
                          }`}
                        >
                          <span
                            className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${
                              contentMode === 'regular'
                                ? 'border-accent/40 bg-accent/15 text-accent'
                                : 'border-line bg-panel text-muted'
                            }`}
                          >
                            <Mic2 className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span
                              className={`block text-xs font-semibold ${
                                contentMode === 'regular' ? 'text-accent' : 'text-ink'
                              }`}
                            >
                              Podcast / Regular
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                              Obrolan, interview, edukasi, atau konten bicara.
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          role="radio"
                          aria-checked={contentMode === 'gaming'}
                          onClick={() => setContentMode('gaming')}
                          disabled={creating}
                          className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                            contentMode === 'gaming'
                              ? 'border-emerald-500/50 bg-emerald-500/10'
                              : 'border-line bg-void/40 hover:border-line-2 hover:bg-panel-2/60'
                          }`}
                        >
                          <span
                            className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${
                              contentMode === 'gaming'
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                                : 'border-line bg-panel text-muted'
                            }`}
                          >
                            <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span
                              className={`block text-xs font-semibold ${
                                contentMode === 'gaming' ? 'text-emerald-400' : 'text-ink'
                              }`}
                            >
                              Gaming (Facecam + Momen)
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                              Deteksi momen lewat sinyal heatmap, reaksi, &amp; audio dengan jumlah rekomendasi fleksibel.
                            </span>
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-line/80 bg-void/45 px-3 py-2 text-xs text-muted">
                      <Clock3 className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                      <span>Durasi klip: Otomatis sesuai konteks pembicaraan &amp; momen</span>
                    </div>

                    <div>
                      <label htmlFor="yt-url" className="mb-2 block font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
                        2. Tempel Link YouTube
                      </label>
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                        <div className="relative flex-1">
                          <input
                            id="yt-url"
                            type="url"
                            value={url}
                            onChange={(e) => {
                              setUrl(e.target.value)
                              if (fieldError) setFieldError(null)
                            }}
                            placeholder="https://www.youtube.com/watch?v=..."
                            autoComplete="off"
                            spellCheck="false"
                            disabled={creating}
                            className="h-11 w-full rounded-xl border border-line bg-void/70 px-4 font-mono text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                          />
                        </div>
                        <button type="submit" disabled={creating} className={`${BTN_PRIMARY} w-full shrink-0 sm:w-auto`}>
                          {creating ? (
                            <>
                              <span
                                className="mr-2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-void/40 border-t-void motion-reduce:animate-none"
                                aria-hidden="true"
                              />
                              Memproses…
                            </>
                          ) : (
                            'Analisis video'
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                  {fieldError && (
                    <p role="alert" className="mt-2.5 px-2 font-mono text-xs text-fail">
                      {fieldError}
                    </p>
                  )}
                </form>
              ) : (
                <form
                  id="panel-upload"
                  role="tabpanel"
                  aria-labelledby="tab-upload"
                  onSubmit={handleUploadSubmit}
                  noValidate
                >
                  <div className="rounded-2xl border border-line bg-panel/70 p-4 shadow-2xl backdrop-blur-sm sm:p-5">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <span className="mb-2 block font-mono text-[11px] uppercase tracking-[0.16em] text-faint">
                          1. Berkas Video (MP4 / MOV / M4V)
                        </span>
                        <input
                          ref={videoInputRef}
                          id="local-video-input"
                          type="file"
                          accept=".mp4,.mov,.m4v,video/mp4,video/quicktime,video/x-m4v"
                          onChange={(e) => {
                            setVideoFile(e.target.files?.[0] || null)
                            if (uploadErrors.video) setUploadErrors((p) => ({ ...p, video: null }))
                          }}
                          disabled={creating}
                          className="sr-only"
                        />
                        <div
                          onClick={() => videoInputRef.current?.click()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              videoInputRef.current?.click()
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          className={`flex min-h-[96px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-3 py-3 text-center transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                            videoFile
                              ? 'border-accent/60 bg-accent/5'
                              : 'border-line hover:border-line-2 hover:bg-panel-2'
                          }`}
                        >
                          <VideoFileIcon />
                          <span className="mt-2 line-clamp-1 max-w-[200px] text-xs font-medium text-ink">
                            {videoFile ? videoFile.name : 'Pilih berkas video'}
                          </span>
                          <span className="mt-0.5 text-[10px] text-faint">
                            {videoFile ? `${(videoFile.size / (1024 * 1024)).toFixed(1)} MB` : 'Maks. 500 MB'}
                          </span>
                        </div>
                        {uploadErrors.video && (
                          <p role="alert" className="mt-2 text-xs text-fail">
                            {uploadErrors.video}
                          </p>
                        )}
                      </div>

                      <div>
                        <span className="mb-2 block font-mono text-[11px] uppercase tracking-[0.16em] text-faint">
                          2. Berkas Subtitle (VTT / SRT)
                        </span>
                        <input
                          ref={subtitleInputRef}
                          id="local-subtitle-input"
                          type="file"
                          accept=".vtt,.srt,text/vtt,application/x-subrip"
                          onChange={(e) => {
                            setSubtitleFile(e.target.files?.[0] || null)
                            if (uploadErrors.subtitle) setUploadErrors((p) => ({ ...p, subtitle: null }))
                          }}
                          disabled={creating}
                          className="sr-only"
                        />
                        <div
                          onClick={() => subtitleInputRef.current?.click()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              subtitleInputRef.current?.click()
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          className={`flex min-h-[96px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-3 py-3 text-center transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                            subtitleFile
                              ? 'border-accent/60 bg-accent/5'
                              : 'border-line hover:border-line-2 hover:bg-panel-2'
                          }`}
                        >
                          <SubtitleFileIcon />
                          <span className="mt-2 line-clamp-1 max-w-[200px] text-xs font-medium text-ink">
                            {subtitleFile ? subtitleFile.name : 'Pilih berkas subtitle'}
                          </span>
                          <span className="mt-0.5 text-[10px] text-faint">
                            {subtitleFile ? `${(subtitleFile.size / 1024).toFixed(1)} KB` : 'VTT atau SRT'}
                          </span>
                        </div>
                        {uploadErrors.subtitle && (
                          <p role="alert" className="mt-2 text-xs text-fail">
                            {uploadErrors.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    {uploadErrors.general && (
                      <p role="alert" className="mt-4 text-xs text-fail">
                        {uploadErrors.general}
                      </p>
                    )}

                    <div className="mt-5 flex flex-col items-center justify-between gap-3 border-t border-line pt-4 sm:flex-row">
                      <p className="text-xs text-faint">
                        Fallback saat IP server terblokir oleh YouTube.
                      </p>
                      <button type="submit" disabled={creating} className={`${BTN_PRIMARY} w-full sm:w-auto`}>
                        {creating ? (
                          <>
                            <span
                              className="mr-2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-void/40 border-t-void motion-reduce:animate-none"
                              aria-hidden="true"
                            />
                            Mengunggah…
                          </>
                        ) : (
                          'Mulai analisis berkas'
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Riwayat Proyek Section */}
              <div className="mt-8 border-t border-line/60 pt-6">
                {/* Header */}
                <div className="flex items-center justify-between">
                  <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">
                    Riwayat Proyek
                    {historyList.length > 0 && (
                      <span className="ml-2 rounded-md bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">
                        {historyList.length}
                      </span>
                    )}
                  </h3>
                  <button
                    type="button"
                    onClick={loadHistory}
                    disabled={historyLoading}
                    className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted hover:text-ink disabled:opacity-40"
                    aria-label="Segarkan daftar riwayat"
                  >
                    {historyLoading ? (
                      <>
                        <span className="h-2.5 w-2.5 animate-spin rounded-full border border-muted border-t-transparent" aria-hidden="true" />
                        Memuat…
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        Segarkan
                      </>
                    )}
                  </button>
                </div>

                {historyList.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                    {/* Search */}
                    <div className="relative col-span-2 min-w-0 sm:col-span-1 sm:flex-1">
                      <label htmlFor="history-search" className="sr-only">Cari riwayat proyek</label>
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" aria-hidden="true" />
                      <input
                        id="history-search"
                        type="search"
                        value={historySearch}
                        onChange={(e) => setHistorySearch(e.target.value)}
                        placeholder="Cari judul atau URL…"
                        className="h-8 w-full min-w-[140px] rounded-lg border border-line bg-void/50 pl-7 pr-3 font-mono text-[11px] text-ink placeholder:text-faint focus:outline-none focus:ring-1 focus:ring-accent"
                      />
                    </div>

                    {/* Status filter */}
                    <div className="relative w-full sm:w-auto">
                      <label htmlFor="history-status" className="sr-only">Filter status</label>
                      <select
                        id="history-status"
                        value={historyStatusFilter}
                        onChange={(e) => setHistoryStatusFilter(e.target.value)}
                        className="h-8 w-full appearance-none rounded-lg border border-line bg-void/50 pl-3 pr-7 font-mono text-[11px] text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                      >
                        <option value="all">Semua status</option>
                        <option value="ready">Selesai</option>
                        <option value="active">Sedang diproses</option>
                        <option value="failed">Gagal</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" aria-hidden="true" />
                    </div>

                    {/* Sort */}
                    <div className="relative w-full sm:w-auto">
                      <label htmlFor="history-sort" className="sr-only">Urutan</label>
                      <select
                        id="history-sort"
                        value={historySort}
                        onChange={(e) => setHistorySort(e.target.value)}
                        className="h-8 w-full appearance-none rounded-lg border border-line bg-void/50 pl-3 pr-7 font-mono text-[11px] text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                      >
                        <option value="newest">Terbaru</option>
                        <option value="oldest">Terlama</option>
                        <option value="title">Judul A–Z</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" aria-hidden="true" />
                    </div>
                  </div>
                )}

                {/* Results */}
                {historyList.length === 0 ? (
                  /* Empty: no projects at all */
                  <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-line/50 bg-panel/20 py-8 text-center">
                    <FileText className="h-8 w-8 text-faint" strokeWidth={1.3} aria-hidden="true" />
                    <p className="mt-3 text-xs font-medium text-muted">Belum ada proyek</p>
                    <p className="mt-1 text-[11px] text-faint">Analisis video YouTube di atas untuk memulai.</p>
                  </div>
                ) : visibleHistory.length === 0 ? (
                  /* Empty: search / filter produced nothing */
                  <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-line/50 bg-panel/20 py-8 text-center">
                    <ListFilter className="h-8 w-8 text-faint" strokeWidth={1.3} aria-hidden="true" />
                    <p className="mt-3 text-xs font-medium text-muted">Tidak ada hasil</p>
                    <p className="mt-1 text-[11px] text-faint">Coba ubah pencarian atau filter status.</p>
                    <button
                      type="button"
                      onClick={() => { setHistorySearch(''); setHistoryStatusFilter('all') }}
                      className="mt-3 font-mono text-[10px] text-accent hover:text-accent-2"
                    >
                      Reset filter
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="mt-3 space-y-1.5" role="list" aria-label="Daftar riwayat proyek">
                      {visibleHistory.map((item) => (
                        <div
                          key={item.id}
                          role="listitem"
                          onClick={() => {
                            getProject(item.id).then(setProject).catch(() => alert('Gagal memuat proyek.'))
                          }}
                          className="group flex cursor-pointer items-center justify-between rounded-xl border border-line bg-panel/40 px-3 py-2.5 transition hover:border-accent/40 hover:bg-panel-2"
                        >
                          <div className="min-w-0 pr-3">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-xs font-medium text-ink group-hover:text-accent">
                                {item.video_title || item.youtube_url || `Proyek #${item.id}`}
                              </p>
                              {item.content_mode === 'gaming' && (
                                <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-emerald-400">
                                  GAMING
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-faint">
                              <span>{new Date(item.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.clips_count ?? 0} klip</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  item.status === 'ready'
                                    ? 'text-ok'
                                    : item.status === 'failed'
                                      ? 'text-fail'
                                      : 'text-accent'
                                }
                              >
                                {STATUS_LABEL[item.status] || item.status}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => handleDeleteHistory(e, item.id)}
                            className="shrink-0 rounded p-1.5 text-faint opacity-0 transition hover:text-fail group-hover:opacity-100 focus-visible:opacity-100"
                            title="Hapus proyek"
                            aria-label={`Hapus proyek ${item.video_title || `#${item.id}`}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Pagination */}
                    {historyPageCount > 1 && (
                      <nav
                        className="mt-4 flex items-center justify-between"
                        aria-label="Paginasi riwayat proyek"
                      >
                        <p className="font-mono text-[10px] text-faint">
                          {(activeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–{Math.min(activeHistoryPage * HISTORY_PAGE_SIZE, historyItems.length)} dari {historyItems.length}
                        </p>
                        <div className="flex items-center gap-1" role="group" aria-label="Kontrol halaman">
                          <button
                            type="button"
                            onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                            disabled={activeHistoryPage === 1}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-panel/40 text-muted transition hover:border-line-2 hover:bg-panel-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                            aria-label="Halaman sebelumnya"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          {Array.from({ length: historyPageCount }, (_, i) => i + 1)
                            .filter((page) => {
                              if (historyPageCount <= 7) return true
                              if (page === 1 || page === historyPageCount) return true
                              if (Math.abs(page - activeHistoryPage) <= 1) return true
                              return false
                            })
                            .reduce((acc, page, idx, arr) => {
                              if (idx > 0 && page - arr[idx - 1] > 1) acc.push('ellipsis')
                              acc.push(page)
                              return acc
                            }, [])
                            .map((item, idx) =>
                              item === 'ellipsis' ? (
                                <span key={`el-${idx}`} className="px-0.5 font-mono text-[11px] text-faint">…</span>
                              ) : (
                                <button
                                  key={item}
                                  type="button"
                                  onClick={() => setHistoryPage(item)}
                                  aria-label={`Halaman ${item}`}
                                  aria-current={item === activeHistoryPage ? 'page' : undefined}
                                  className={`inline-flex h-7 w-7 items-center justify-center rounded-lg font-mono text-[11px] transition ${
                                    item === activeHistoryPage
                                      ? 'border border-accent/50 bg-accent/10 font-medium text-accent'
                                      : 'border border-line bg-panel/40 text-muted hover:border-line-2 hover:bg-panel-2 hover:text-ink'
                                  }`}
                                >
                                  {item}
                                </button>
                              ),
                            )}

                          <button
                            type="button"
                            onClick={() => setHistoryPage((p) => Math.min(historyPageCount, p + 1))}
                            disabled={activeHistoryPage === historyPageCount}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-panel/40 text-muted transition hover:border-line-2 hover:bg-panel-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                            aria-label="Halaman berikutnya"
                          >
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </nav>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <section aria-busy={isActive} className="rise">
              <div className="relative overflow-hidden rounded-2xl border border-line bg-panel/70 p-5 backdrop-blur-sm sm:p-7">
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent"
                  aria-hidden="true"
                />

                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Proyek</p>
                    <h2
                      className="mt-1.5 truncate font-display text-lg font-semibold text-ink sm:text-xl"
                      title={heading}
                    >
                      {heading}
                    </h2>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      {duration && <span className="font-mono">{duration}</span>}
                      {project.source_type === 'upload' ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-faint">
                          <span className="h-1.5 w-1.5 rounded-full bg-accent/60" aria-hidden="true" />
                          Berkas lokal
                        </span>
                      ) : (
                        <a
                          href={project.youtube_url}
                          target="_blank"
                          rel="noreferrer"
                          className="max-w-full truncate font-mono text-faint underline-offset-2 hover:text-muted hover:underline"
                        >
                          {project.youtube_url}
                        </a>
                      )}
                    </div>
                  </div>

                  <div
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className="flex shrink-0 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em]"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${dotClass} ${
                        isActive ? 'animate-pulse motion-reduce:animate-none' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className={readoutClass}>{STATUS_LABEL[status] || status}</span>
                  </div>
                </div>

                <div className="mt-8">
                  <StatusTracker status={status} />
                </div>

                {fatalError ? (
                  <div className="mt-7 border-t border-line pt-6">
                    <ErrorBox title="Koneksi bermasalah" message={fatalError} />
                    <div className="mt-4">
                      <button type="button" onClick={reset} className={BTN_GHOST}>
                        Mulai ulang
                      </button>
                    </div>
                  </div>
                ) : status === 'ready' ? (
                  <div className="mt-7 flex flex-col gap-5 border-t border-line pt-6 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <p className="font-display text-2xl font-semibold text-ink">
                        <span className="text-accent">{clipCount}</span> klip siap
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        Tinjau rekomendasi di bawah, lalu siapkan klip untuk diedit.
                      </p>
                    </div>
                    <button type="button" onClick={reset} className={BTN_GHOST}>
                      Analisis video lain
                    </button>
                  </div>
                ) : status === 'failed' ? (
                  <div className="mt-7 border-t border-line pt-6">
                    <ErrorBox
                      title="Pemrosesan gagal"
                      message={project.error_message || 'Terjadi kesalahan saat memproses video.'}
                    />
                    <div className="mt-4">
                      <button type="button" onClick={reset} className={BTN_GHOST}>
                        Coba video lain
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-7 flex items-center justify-between gap-3 border-t border-line pt-6">
                    <p className="text-sm text-muted">Halaman ini memperbarui otomatis.</p>
                    <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">
                      Polling 2 dtk
                    </span>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {project?.status === 'ready' && (
          <ClipList
            project={project}
            onRefresh={refresh}
            onReset={reset}
            onOpenEditor={(clip) => setEditingClipId(clip.id)}
          />
        )}
          </>
        )}
      </main>

      <footer className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">X7 Clipper · Pemrosesan lokal</p>
      </footer>
    </>
  )

  return editingClip ? (
    <div className="relative flex min-h-screen flex-col">{content}</div>
  ) : (
    <DarkGradientBg>{content}</DarkGradientBg>
  )
}
