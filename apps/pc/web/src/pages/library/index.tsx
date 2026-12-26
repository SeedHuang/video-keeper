// src/pages/library/index.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { HTMLAttributes } from 'react'
import { useNavigate, useSearchParams } from '@umijs/max'
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Drawer,
  Empty,
  Input,
  Modal,
  Segmented,
  Select,
  Statistic,
  Table,
  Tag,
} from 'antd'
import type { InputRef, TableColumnsType } from 'antd'
import { api, BASE, getToken } from '@/services/api'
import {
  decodeSubtitleBytes,
  subtitleExtOf,
  subtitleLabel,
  subtitleLangOf,
  subtitleSrcLang,
  toVtt,
} from './subtitle'
import { usePolling } from '@/hooks/usePolling'
import type { KeeperImportTask } from '@/types/keeper'
import { ACTIVE_PHASES, sameImportTasks, summarizeImportProgress } from '@/pages/uploads/import-center'

const VIEWS = ['byIp', 'byPerson', 'byFile'] as const
export type View = (typeof VIEWS)[number]

const VIEW_LABEL: Record<View, string> = { byIp: '按作品', byPerson: '按人物', byFile: '按文件' }
const KIND_LABEL: Record<string, string> = { all: '全部', video: '视频', audio: '音频', subtitle: '字幕', lyric: '歌词' }
const IP_KIND_LABEL: Record<string, string> = { movie: '电影', episode: '剧集', music: '音乐' }
const ROLE_LABEL: Record<string, string> = { actor: '演员', director: '导演', character: '角色', author: '作者', voicer: '歌手' }
const KIND_FILTERS = ['all', 'video', 'audio', 'subtitle', 'lyric'] as const
const ROLE_FILTERS = ['all', 'actor', 'director', 'character', 'author', 'voicer'] as const
const CREDIT_ROLES = ['actor', 'director', 'character', 'author', 'voicer'] as const
const CREDIT_ROLE_OPTIONS = CREDIT_ROLES.map((value) => ({ value, label: ROLE_LABEL[value] }))
const ROOT_LOST_TEXT = '资源目录丢失或没有权限，请重新选择目录'
const NO_ROOT_NOTICE = '尚未选择资源目录：请在概览页选择目录后再回来'
const SUMMARY_LOST_NOTICE = '目录丢失或不可读，请重新选择目录'
const TOAST_KEY = 'library-toast'

type Row = Record<string, unknown>

interface ConfigResp {
  resourceRoot?: string | null
  settings?: { resourcePath?: string | null }
}

interface Summary {
  usedBytes?: number
  reclaimableBytes?: number
  ipCount?: number
  fileCount?: number
}

interface ItemsResp {
  items?: Row[]
  counts?: Record<string, number>
  roleCounts?: Record<string, number>
}

interface CreditRow {
  person_id?: string
  name?: string
  role?: string
  character_name?: string | null
  cast_role?: string | null
}

interface IpDetail {
  ip?: {
    id?: string
    poster?: string | null
    title?: string
    overview?: string | null
    kind?: string
    year?: number | null
    foreignName?: string | null
    airDate?: string | null
    tags?: string[]
  } | null
  credits?: CreditRow[]
  materials?: Row[]
  origin?: { title?: string; year?: number | null; overview?: string | null; authors?: string[] } | null
}

interface PersonDetail {
  works?: Row[]
}

interface SubtitleEnqueueResp {
  disabled?: boolean
  reason?: string
  created?: number
  skipped?: number
  items?: { ipId?: string; state?: string; reason?: string | null }[]
  outcomes?: { jobId?: string; state?: string; verdict?: string; score?: number; reason?: string }[]
  paused?: string | null
  error?: string
  message?: string
}

/** 把字幕下载接口结果翻成用户能看懂的一句话 */
function summarizeSubtitleResponse(body: SubtitleEnqueueResp): { bound: number; text: string } {
  if (body.disabled === true) {
    return { bound: 0, text: '尚未配置字幕 token：请到「设置」→「抓取与字幕」填写 assrt token 后重试。' }
  }
  if (body.error === 'E_NO_RESOURCE') {
    return { bound: 0, text: '尚未选择资源目录：请先在概览页选择资源目录后再下载字幕。' }
  }
  if (body.error === 'E_PROVIDER_AUTH' || (typeof body.paused === 'string' && body.paused !== '')) {
    return {
      bound: 0,
      text: `字幕源鉴权失败或配额受限：${body.paused ?? body.message ?? '请检查 assrt token 后重试'}`,
    }
  }
  const outcomes = Array.isArray(body.outcomes) ? body.outcomes : []
  const items = Array.isArray(body.items) ? body.items : []
  const bound = outcomes.filter((item) => item.verdict === 'bound').length
  const noMatch = outcomes.filter((item) => item.verdict === 'rejected' || item.state === 'no_match')
  const failed = outcomes.filter((item) => item.state === 'failed')
  const retrying = outcomes.filter((item) => item.state === 'queued').length
  const pending = items.filter((item) => item.state === 'skipped' && item.reason === 'job_pending').length
  const hasSubtitle = items.filter(
    (item) => item.state === 'skipped' && (item.reason === 'bound_subtitle' || item.reason === 'local_subtitle'),
  ).length
  const embedded = items.filter((item) => item.state === 'skipped' && item.reason === 'embedded_track').length
  const notVideo = items.filter((item) => item.state === 'rejected' && item.reason === 'not_video').length
  const missing = items.filter((item) => item.state === 'rejected' && item.reason !== 'not_video').length
  const parts: string[] = []
  if (bound > 0) parts.push(`已下载并绑定 ${bound} 条字幕`)
  if (pending > 0) parts.push(`${pending} 个已在下载队列中`)
  if (hasSubtitle > 0) parts.push(`${hasSubtitle} 个已有字幕，无需重复下载`)
  if (embedded > 0) parts.push(`${embedded} 个视频内嵌字幕，无需下载`)
  if (notVideo > 0) parts.push(`跳过 ${notVideo} 个（非视频作品）`)
  if (missing > 0) parts.push(`跳过 ${missing} 个（作品已不存在）`)
  if (noMatch.length > 0) parts.push(`未匹配 ${noMatch.length} 个：${asString(noMatch[0]?.reason)}`)
  if (failed.length > 0) parts.push(`失败 ${failed.length} 个：${asString(failed[0]?.reason)}`)
  if (retrying > 0) parts.push(`等待重试 ${retrying} 个`)
  if (parts.length === 0) return { bound, text: '没有产生字幕下载结果，请稍后重试。' }
  return { bound, text: parts.join('；') }
}

interface NoticeState {
  text: string
  kind: 'danger' | 'warn' | 'info'
}

interface ConfirmOpts {
  title: string
  message: string
  okText?: string
  danger?: boolean
}

type ModalState =
  | { kind: 'confirm'; title: string; message: string; okText: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'alert'; title: string; message: string; okText: string; resolve: () => void }
  | {
      kind: 'credit'
      title: string
      okText: string
      role: string
      name: string
      error: string
      resolve: (value: { role: string; name: string } | null) => void
    }

/**
 * 深链解析（T16 判据口径）：非空 path 优先落 byFile；`?path=` 存在但为空串按空值落 byIp；
 * 否则按合法 view，非法/空落 byIp。searchParams.get 已解码一次，这里不再 decodeURIComponent。
 */
export function resolveLibraryView(searchParams: URLSearchParams): View {
  const raw = searchParams.get('path')
  if (raw !== null) return raw === '' ? 'byIp' : 'byFile'
  const view = searchParams.get('view')
  return (VIEWS as readonly string[]).includes(view ?? '') ? (view as View) : 'byIp'
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return fallback
  return String(value)
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function rawSize(row: Row | null | undefined): number | undefined {
  if (row === null || row === undefined) return undefined
  const value = row.size_bytes ?? row.sizeBytes
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function fmtBytes(n: number | undefined | null): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`
}

function fmtTime(ts: unknown): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '—'
  return new Date(ts).toLocaleString()
}

function fmtDuration(seconds: unknown): string {
  const raw = typeof seconds === 'number' ? seconds : Number(seconds)
  if (!Number.isFinite(raw) || raw <= 0) return '—'
  const total = Math.round(raw)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter((seg) => seg !== '').pop() ?? path
}

function rowKey(row: Row): string {
  return asString(row.path ?? row.id)
}

function fileTitle(row: Row): string {
  const p = asString(row.path)
  if (p !== '') return baseName(p)
  return asString(row.name)
}

type PlayKind = 'video' | 'audio'

const PLAY_VIDEO_EXTS = ['mp4', 'avi', 'mov', 'mkv', 'webm', '3gp', 'flv', 'mpeg']
const PLAY_AUDIO_EXTS = ['wav', 'aiff', 'flac', 'alac', 'mp3', 'aac']

/** 只有视频 / 音频可播放；字幕、歌词始终返回 null */
function filePlayKind(row: Row): PlayKind | null {
  const kind = asString(row.kind)
  if (kind === 'video' || kind === 'audio') return kind
  if (kind === 'subtitle' || kind === 'lyric') return null
  const ext = asString(row.path).split('.').pop()?.toLowerCase() ?? ''
  if (PLAY_VIDEO_EXTS.includes(ext)) return 'video'
  if (PLAY_AUDIO_EXTS.includes(ext)) return 'audio'
  return null
}

function mediaUrl(relPath: string): string {
  const token = getToken() ?? ''
  return `${BASE}/api/media/file?path=${encodeURIComponent(relPath)}&token=${encodeURIComponent(token)}`
}

interface PlayingMedia {
  path: string
  title: string
  kind: PlayKind
  ipId: string
}

interface PlayerSubtitleTrack {
  path: string
  label: string
  srcLang: string
  url: string
}

interface AudioTrackVM {
  index: number
  codec: string
  channels: number | null
  language: string | null
  default: boolean
  supported: boolean
}

interface AudioTracksResp {
  mode?: 'direct' | 'external'
  defaultTrack?: number | null
  tracks?: AudioTrackVM[]
}

interface AudioPrepResp {
  state?: 'preparing' | 'ready' | 'failed'
  key?: string
  url?: string
  progress?: number
  error?: string
}

const AUDIO_LANG_LABEL: Record<string, string> = {
  chi: '中文',
  zho: '中文',
  zh: '中文',
  eng: '英语',
  en: '英语',
  jpn: '日语',
  ja: '日语',
}

function audioTrackLabel(track: AudioTrackVM, order: number): string {
  const channel =
    track.channels === 6 ? '5.1' : track.channels === 2 ? '2.0' : track.channels !== null ? `${track.channels}声道` : ''
  const lang = AUDIO_LANG_LABEL[(track.language ?? '').toLowerCase()] ?? track.language ?? ''
  return [`#${order + 1}`, track.codec.toUpperCase(), channel, lang, track.default ? '默认' : '']
    .filter((part) => part !== '')
    .join(' ')
}

function preparedMediaUrl(path: string): string {
  const token = getToken() ?? ''
  const separator = path.includes('?') ? '&' : '?'
  return `${BASE}${path}${separator}token=${encodeURIComponent(token)}`
}

function PlayModal({ media, onClose }: { media: PlayingMedia; onClose: () => void }) {
  const [error, setError] = useState('')
  const [audioMode, setAudioMode] = useState<'direct' | 'external'>('direct')
  const [audioTracks, setAudioTracks] = useState<AudioTrackVM[]>([])
  const [activeAudioIndex, setActiveAudioIndex] = useState<number | null>(null)
  const [audioSrc, setAudioSrc] = useState('')
  const [audioHint, setAudioHint] = useState('')
  const [audioLoadText, setAudioLoadText] = useState('')
  const [tracks, setTracks] = useState<PlayerSubtitleTrack[]>([])
  const [activeSub, setActiveSub] = useState(-1)
  const [subLoading, setSubLoading] = useState(false)
  const [subHint, setSubHint] = useState('')
  const mediaRef = useRef<HTMLMediaElement | null>(null)
  const trackAudioRef = useRef<HTMLAudioElement | null>(null)
  const audioSeqRef = useRef(0)
  const audioTimerRef = useRef<number | undefined>(undefined)
  /** 首次准备音轨时先暂停画面，等音轨就绪后一起自动播放，避免无声播出一大段 */
  const audioWaitingRef = useRef(false)

  useEffect(
    () => () => {
      const el = mediaRef.current
      if (el !== null) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
      const audio = trackAudioRef.current
      if (audio !== null) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
    },
    [],
  )

  /** 准备（AAC 直接提取、DTS/AC3/EAC3 转 AAC）选中的内置音轨，完成后换上新的 audio 源 */
  const prepareAudioTrack = useCallback(
    (track: AudioTrackVM) => {
      const seq = audioSeqRef.current + 1
      audioSeqRef.current = seq
      if (audioTimerRef.current !== undefined) {
        window.clearTimeout(audioTimerRef.current)
        audioTimerRef.current = undefined
      }
      setActiveAudioIndex(track.index)
      setAudioLoadText(`正在准备 ${track.codec.toUpperCase()} 音轨…`)
      const apply = (body: AudioPrepResp) => {
        if (seq !== audioSeqRef.current) return
        if (body.state === 'preparing') {
          const pct = typeof body.progress === 'number' && body.progress > 0 ? ` ${Math.round(body.progress)}%` : ''
          setAudioLoadText(`正在准备 ${track.codec.toUpperCase()} 音轨…${pct}`)
          audioTimerRef.current = window.setTimeout(() => void poll(), 600)
          return
        }
        if (body.state === 'ready' && typeof body.url === 'string' && body.url !== '') {
          setAudioLoadText('')
          setAudioSrc(preparedMediaUrl(body.url))
          return
        }
        if (body.state === 'failed') {
          setAudioLoadText('')
          audioWaitingRef.current = false
          setError(`音轨准备失败：${body.error ?? '未知原因'}；可尝试切换其他音轨。`)
          return
        }
        setAudioLoadText('')
      }
      const poll = async () => {
        try {
          const res = await api(
            `/api/media/audio-track?path=${encodeURIComponent(media.path)}&track=${encodeURIComponent(String(track.index))}`,
          )
          if (!res.ok) {
            setAudioLoadText('')
            return
          }
          apply((await res.json().catch(() => ({}))) as AudioPrepResp)
        } catch {
          setAudioLoadText('')
        }
      }
      void (async () => {
        try {
          const res = await api('/api/media/audio-track', {
            method: 'POST',
            body: JSON.stringify({ path: media.path, track: track.index }),
          })
          if (!res.ok) {
            if (seq === audioSeqRef.current) setAudioLoadText('')
            return
          }
          apply((await res.json().catch(() => ({}))) as AudioPrepResp)
        } catch {
          if (seq === audioSeqRef.current) setAudioLoadText('')
        }
      })()
    },
    [media.path],
  )

  // 读取视频内置音轨：默认音轨 Chromium 不支持（DTS/EAC3/AC3）时切到可解码音轨并提示用户可切换
  useEffect(() => {
    if (media.kind !== 'video') return
    setAudioMode('direct')
    setAudioTracks([])
    setActiveAudioIndex(null)
    setAudioSrc('')
    setAudioHint('')
    setAudioLoadText('')
    audioWaitingRef.current = false
    let cancelled = false
    void (async () => {
      try {
        const res = await api(`/api/media/audio-tracks?path=${encodeURIComponent(media.path)}`)
        if (!res.ok) return
        const body = (await res.json().catch(() => ({}))) as AudioTracksResp
        if (cancelled) return
        const list = Array.isArray(body.tracks) ? body.tracks : []
        if (body.mode !== 'external' || list.length === 0) return
        const first = list[0]
        const fallback = list.find((track) => track.index === body.defaultTrack) ?? list.find((track) => track.supported) ?? first
        if (fallback === undefined) return
        setAudioMode('external')
        setAudioTracks(list)
        audioWaitingRef.current = true
        if (mediaRef.current !== null && !mediaRef.current.paused) mediaRef.current.pause()
        if (first !== undefined && !first.supported) {
          if (fallback.supported && list.some((track) => track.supported)) {
            setAudioHint(
              `默认音轨 ${first.codec.toUpperCase()} 内置播放器不支持，已切换到 ${fallback.codec.toUpperCase()} 音轨，可在下方切换`,
            )
          } else {
            setAudioHint(`当前音轨 ${first.codec.toUpperCase()} 内置播放器不支持，已自动转为 AAC 播放`)
          }
        }
        prepareAudioTrack(fallback)
      } catch {
        // 读取音轨失败时保持原样直接播放
      }
    })()
    return () => {
      cancelled = true
      audioSeqRef.current += 1
      if (audioTimerRef.current !== undefined) {
        window.clearTimeout(audioTimerRef.current)
        audioTimerRef.current = undefined
      }
    }
  }, [media.kind, media.path, prepareAudioTrack])

  // 外部音轨与画面保持同步：播放/暂停/拖动/倍速/音量/静音都镜像到 audio 元素
  const syncTrackAudio = useCallback(() => {
    const video = mediaRef.current
    const audio = trackAudioRef.current
    if (video === null || audio === null) return
    if (Number.isFinite(video.currentTime) && Math.abs(audio.currentTime - video.currentTime) > 0.05) {
      try {
        audio.currentTime = video.currentTime
      } catch {
        // 音频元数据未就绪时忽略，loadedmetadata 后会再同步
      }
    }
    audio.playbackRate = video.playbackRate || 1
    audio.volume = video.volume
    audio.muted = video.muted
    if (!video.paused && !video.ended) void audio.play().catch(() => {})
  }, [])

  useEffect(() => {
    if (audioMode !== 'external' || audioSrc === '') return
    const timer = window.setInterval(() => {
      const video = mediaRef.current
      const audio = trackAudioRef.current
      if (video === null || audio === null || video.paused || video.ended || audio.readyState < 2) return
      const drift = audio.currentTime - video.currentTime
      if (Math.abs(drift) > 0.25) {
        try {
          audio.currentTime = video.currentTime
        } catch {
          // ignore
        }
      }
      if (audio.paused) void audio.play().catch(() => {})
    }, 500)
    return () => window.clearInterval(timer)
  }, [audioMode, audioSrc])

  const onVideoPlay = () => {
    const video = mediaRef.current
    if (audioMode === 'external' && audioSrc === '' && audioWaitingRef.current && video !== null) {
      // 音轨还在准备：先暂停画面，等音轨就绪后再一起自动播放
      video.pause()
      return
    }
    syncTrackAudio()
  }
  const onVideoPause = () => trackAudioRef.current?.pause()
  const onTrackAudioReady = () => {
    syncTrackAudio()
    const video = mediaRef.current
    if (audioWaitingRef.current) {
      audioWaitingRef.current = false
      if (video !== null && video.paused) void video.play().catch(() => {})
    }
  }
  const onVideoSeeked = () => syncTrackAudio()
  const onVideoRateChange = () => {
    const video = mediaRef.current
    const audio = trackAudioRef.current
    if (video !== null && audio !== null) audio.playbackRate = video.playbackRate || 1
  }
  const onVideoVolumeChange = () => {
    const video = mediaRef.current
    const audio = trackAudioRef.current
    if (video !== null && audio !== null) {
      audio.volume = video.volume
      audio.muted = video.muted
    }
  }
  const onVideoEnded = () => trackAudioRef.current?.pause()

  // 加载该 IP 绑定的字幕：srt/ass/ssa 在渲染端转成 WebVTT 后挂到 <track>
  useEffect(() => {
    if (media.kind !== 'video') return
    const ipId = media.ipId.trim()
    if (ipId === '') {
      setSubHint('未关联作品，无法加载字幕')
      return
    }
    let cancelled = false
    const urls: string[] = []
    setSubLoading(true)
    setSubHint('')
    void (async () => {
      try {
        const detailRes = await api(`/api/library/ip/${encodeURIComponent(ipId)}`)
        if (!detailRes.ok) {
          if (!cancelled) setSubHint('字幕加载失败')
          return
        }
        const detail = (await detailRes.json().catch(() => ({}))) as IpDetail
        const materials = Array.isArray(detail.materials) ? detail.materials : []
        const subtitles = materials.filter(
          (material) => asString(material.kind) === 'subtitle' && subtitleExtOf(asString(material.path)) !== '',
        )
        if (subtitles.length === 0) {
          if (!cancelled) setSubHint('未找到字幕，可先在资源页点「下载字幕」')
          return
        }
        if (typeof URL.createObjectURL !== 'function') {
          if (!cancelled) {
            setTracks([])
            setSubHint('当前环境不支持字幕轨显示')
          }
          return
        }
        const loaded: { path: string; lang: string; url: string }[] = []
        for (const material of subtitles) {
          const path = asString(material.path)
          const res = await api(`/api/media/file?path=${encodeURIComponent(path)}`)
          if (!res.ok) continue
          const bytes = await res.arrayBuffer()
          const vtt = toVtt(path, decodeSubtitleBytes(bytes))
          const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt;charset=utf-8' }))
          urls.push(url)
          loaded.push({ path, lang: subtitleLangOf(material.lang, path), url })
        }
        if (cancelled) return
        const counts = new Map<string, number>()
        for (const item of loaded) counts.set(item.lang, (counts.get(item.lang) ?? 0) + 1)
        const next = loaded.map((item) => ({
          path: item.path,
          label:
            (counts.get(item.lang) ?? 0) > 1
              ? `${subtitleLabel(item.lang)} · ${baseName(item.path)}`
              : subtitleLabel(item.lang),
          srcLang: subtitleSrcLang(item.lang),
          url: item.url,
        }))
        setTracks(next)
        setActiveSub(next.length > 0 ? 0 : -1)
        if (next.length === 0) setSubHint('字幕文件无法读取')
      } catch {
        if (!cancelled) setSubHint('字幕加载失败')
      } finally {
        if (!cancelled) setSubLoading(false)
      }
    })()
    return () => {
      cancelled = true
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [media.kind, media.ipId, media.path])

  // 切换字幕轨道：Chromium 下直接改 textTracks.mode 才会立即生效
  useEffect(() => {
    if (media.kind !== 'video') return
    const el = mediaRef.current
    if (el === null || !el.textTracks) return
    const apply = () => {
      for (let i = 0; i < el.textTracks.length; i += 1) {
        const track = el.textTracks[i]
        if (track !== undefined) track.mode = i === activeSub ? 'showing' : 'disabled'
      }
    }
    apply()
    el.addEventListener('loadedmetadata', apply)
    const timer = window.setTimeout(apply, 150)
    return () => {
      el.removeEventListener('loadedmetadata', apply)
      window.clearTimeout(timer)
    }
  }, [media.kind, tracks, activeSub])

  const onError = () => setError('当前格式无法在应用内播放，请尝试用系统播放器打开。')

  return (
    <Modal
      open
      title={media.title}
      onCancel={onClose}
      width={media.kind === 'video' ? 860 : 440}
      centered
      footer={
        <Button size="small" autoInsertSpace={false} onClick={onClose}>
          关闭
        </Button>
      }
    >
      <div className="player-body" data-testid="library.player">
        {error !== '' ? <Alert type="error" showIcon message={error} /> : null}
        {media.kind === 'video' ? (
          <video
            data-testid="library.player-video"
            ref={(el) => {
              mediaRef.current = el
            }}
            src={mediaUrl(media.path)}
            controls
            autoPlay
            playsInline
            onError={onError}
            onPlay={onVideoPlay}
            onPause={onVideoPause}
            onSeeking={onVideoSeeked}
            onSeeked={onVideoSeeked}
            onRateChange={onVideoRateChange}
            onVolumeChange={onVideoVolumeChange}
            onEnded={onVideoEnded}
          >
            {tracks.map((track, index) => (
              <track
                key={track.path}
                kind="subtitles"
                src={track.url}
                srcLang={track.srcLang}
                label={track.label}
                default={index === activeSub}
              />
            ))}
          </video>
        ) : (
          <audio
            data-testid="library.player-audio"
            ref={(el) => {
              mediaRef.current = el
            }}
            src={mediaUrl(media.path)}
            controls
            autoPlay
            onError={onError}
          />
        )}
        {media.kind === 'video' && audioMode === 'external' ? (
          <audio
            data-testid="library.player-audio-track"
            hidden
            ref={(el) => {
              trackAudioRef.current = el
            }}
            src={audioSrc === '' ? undefined : audioSrc}
            preload="auto"
            onLoadedMetadata={onTrackAudioReady}
            onError={() => {
              audioWaitingRef.current = false
              setError('音轨播放失败，可尝试切换其他音轨。')
            }}
          />
        ) : null}
        {audioMode === 'external' && audioHint !== '' ? (
          <p className="meta" data-testid="library.player-audio-hint">
            {audioHint}
          </p>
        ) : null}
        {audioLoadText !== '' ? (
          <p className="meta" data-testid="library.player-audio-loading">
            {audioLoadText}
          </p>
        ) : null}
        {media.kind === 'video' && audioMode === 'external' && audioTracks.length > 0 ? (
          <div className="player-subs" data-testid="library.player-audios">
            <div className="chips">
              {audioTracks.map((track, order) => (
                <button
                  key={track.index}
                  type="button"
                  className={`chip ${activeAudioIndex === track.index ? 'on' : ''}`}
                  data-audio-track={track.index}
                  onClick={() => prepareAudioTrack(track)}
                >
                  {audioTrackLabel(track, order)}
                  {track.supported ? '' : '（不支持）'}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {media.kind === 'video' ? (
          <div className="player-subs" data-testid="library.player-subtitles">
            <div className="chips">
              {tracks.length > 0 ? (
                <button
                  type="button"
                  className={`chip ${activeSub < 0 ? 'on' : ''}`}
                  data-subtitle-off
                  onClick={() => setActiveSub(-1)}
                >
                  字幕：关
                </button>
              ) : null}
              {tracks.map((track, index) => (
                <button
                  key={track.path}
                  type="button"
                  className={`chip ${activeSub === index ? 'on' : ''}`}
                  data-subtitle-track={index}
                  onClick={() => setActiveSub(index)}
                >
                  {track.label}
                </button>
              ))}
              {tracks.length === 0 ? (
                <span className="meta">{subLoading ? '字幕加载中…' : subHint !== '' ? subHint : '无可用字幕'}</span>
              ) : null}
            </div>
          </div>
        ) : null}
        <p className="meta">{media.path}</p>
      </div>
    </Modal>
  )
}

function roleValues(roles: unknown): string[] {
  return asString(roles)
    .split(',')
    .filter((role) => role !== '')
}

function rolesText(roles: unknown): string {
  return roleValues(roles)
    .map((role) => ROLE_LABEL[role] ?? role)
    .join(' / ')
}

function resolveAbs(root: string, target: string): string {
  if (/^[a-zA-Z]:[\\/]/.test(target) || target.startsWith('/') || target.startsWith('\\\\')) return target
  return root !== '' ? `${root}\\${target.replace(/\//g, '\\')}` : target
}

/** 取文件相对路径所在的目录（传给 shell 打开目录而不是直接播放文件） */
function dirOfRel(target: string): string {
  const index = Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\'))
  return index > 0 ? target.slice(0, index) : ''
}

function CoverImage({ poster, alt, size }: { poster: unknown; alt: string; size: 'thumb' | 'drawer' }) {
  const posterText = asString(poster)
  const [src, setSrc] = useState('')
  useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    setSrc('')
    if (posterText === '') return
    if (posterText.startsWith('/api/library/cover/')) {
      void api(posterText)
        .then(async (res) => {
          if (!res.ok || cancelled) return
          const blob = await res.blob().catch(() => null)
          if (!blob || cancelled) return
          if (typeof URL.createObjectURL !== 'function') return
          objectUrl = URL.createObjectURL(blob)
          setSrc(objectUrl)
        })
        .catch(() => {})
    } else if (/^(https?:)?\/\//.test(posterText) || posterText.startsWith('data:')) {
      setSrc(posterText)
    }
    return () => {
      cancelled = true
      if (objectUrl !== '' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(objectUrl)
    }
  }, [posterText])
  if (src === '') return null
  return (
    <img
      className={`cover-${size}`}
      src={src}
      alt={alt === '' ? '封面' : alt}
      data-testid={`cover.${size}`}
      style={
        size === 'thumb'
          ? { width: 36, height: 48, objectFit: 'cover', borderRadius: 4, marginRight: 10, flexShrink: 0 }
          : { width: 120, height: 160, objectFit: 'cover', borderRadius: 6, marginBottom: 10 }
      }
    />
  )
}

function NameCell({
  title,
  year = null,
  meta = '',
  poster = null,
}: {
  title: string
  year?: unknown
  meta?: string
  poster?: unknown
}) {
  const yearText = year === null || year === undefined || year === '' ? '' : String(year)
  const text = (
    <>
      <div className="name">
        {title}
        {yearText !== '' ? <span className="year">{yearText}</span> : null}
      </div>
      {meta !== '' ? <div className="meta">{meta}</div> : null}
    </>
  )
  if (asString(poster) === '') return text
  return (
    <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
      <CoverImage poster={poster} alt={title} size="thumb" />
      <div style={{ minWidth: 0 }}>{text}</div>
    </div>
  )
}

function RoleBadges({ roles }: { roles: unknown }) {
  return (
    <>
      {roleValues(roles).map((role, index) => (
        <Tag key={`${role}-${index}`}>
          {ROLE_LABEL[role] ?? role}
        </Tag>
      ))}
    </>
  )
}

function StatusBadge({ row }: { row: Row }) {
  const state = asString(row.state)
  if (state === 'orphan') return <Tag color="yellow">孤立</Tag>
  if (state === 'missing') return <Tag color="red">缺失</Tag>
  if (state === 'rejected') return <Tag>重复</Tag>
  return null
}

export default function Library() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { message } = AntdApp.useApp()
  const view = resolveLibraryView(searchParams)
  const path = searchParams.get('path') ?? ''

  const aliveRef = useRef(true)
  const loadSeqRef = useRef(0)
  const drawerSeqRef = useRef(0)
  const pendingPathRef = useRef<string | null>(path !== '' ? path : null)
  const searchRef = useRef<InputRef | null>(null)
  const activeImportRef = useRef(false)

  const [root, setRoot] = useState('')
  const [rootLost, setRootLost] = useState(false)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [keyword, setKeyword] = useState('')
  const [kind, setKind] = useState('all')
  const [role, setRole] = useState('all')
  const [ips, setIps] = useState<Row[]>([])
  const [people, setPeople] = useState<Row[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  const [roleCounts, setRoleCounts] = useState<Record<string, number> | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [rebuilding, setRebuilding] = useState(false)
  const [deepseekConfigured, setDeepseekConfigured] = useState(false)
  const [syncBusy, setSyncBusy] = useState<'incremental' | 'full' | 'resync' | null>(null)
  const [subtitleBusy, setSubtitleBusy] = useState<{ ids: string[]; source: 'row' | 'batch' } | null>(null)
  const [importTasks, setImportTasks] = useState<KeeperImportTask[]>([])
  const [modal, setModal] = useState<ModalState | null>(null)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState<'file' | 'ip' | 'person'>('file')
  const [drawerFile, setDrawerFile] = useState<Row | null>(null)
  const [drawerIp, setDrawerIp] = useState<Row | null>(null)
  const [drawerPerson, setDrawerPerson] = useState<Row | null>(null)
  const [ipDetail, setIpDetail] = useState<IpDetail | null>(null)
  const [ipLoading, setIpLoading] = useState(false)
  const [ipError, setIpError] = useState('')
  const [personDetail, setPersonDetail] = useState<PersonDetail | null>(null)
  const [personLoading, setPersonLoading] = useState(false)
  const [personError, setPersonError] = useState('')
  const [playing, setPlaying] = useState<PlayingMedia | null>(null)

  const startPlay = useCallback((row: Row, fallbackIpId = '') => {
    const kind = filePlayKind(row)
    const filePath = asString(row.path)
    if (kind === null || filePath === '') return
    setPlaying({
      path: filePath,
      title: fileTitle(row),
      kind,
      ipId: asString(row.ip_id) !== '' ? asString(row.ip_id) : fallbackIpId,
    })
  }, [])

  const showToast = useCallback(
    (text: string, kind: 'ok' | 'warn' | 'error' = 'ok') => {
      message.open({
        content: text,
        type: kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'success',
        key: TOAST_KEY,
        duration: 2.6,
      })
    },
    [message],
  )

  useEffect(
    () => () => {
      message.destroy(TOAST_KEY)
    },
    [message],
  )

  // 深链 path 同步：consume 过之后不再因无关重载反复打开抽屉
  useEffect(() => {
    pendingPathRef.current = path !== '' ? path : null
  }, [path])

  const closeDrawer = useCallback(() => {
    drawerSeqRef.current += 1
    setDrawerOpen(false)
  }, [])

  const openFileDrawer = useCallback((row: Row) => {
    drawerSeqRef.current += 1
    setDrawerMode('file')
    setDrawerFile(row)
    setDrawerIp(null)
    setDrawerPerson(null)
    setIpDetail(null)
    setPersonDetail(null)
    setIpError('')
    setPersonError('')
    setIpLoading(false)
    setPersonLoading(false)
    setDrawerOpen(true)
  }, [])

  const openIpDrawer = useCallback(async (row: Row) => {
    const id = asString(row.id)
    const seq = ++drawerSeqRef.current
    setDrawerMode('ip')
    setDrawerIp(row)
    setDrawerFile(null)
    setDrawerPerson(null)
    setPersonDetail(null)
    setIpDetail(null)
    setIpError('')
    setIpLoading(true)
    setDrawerOpen(true)
    if (id === '') {
      setIpLoading(false)
      return
    }
    try {
      const res = await api(`/api/library/ip/${encodeURIComponent(id)}`)
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      if (!res.ok) {
        setIpError('详情加载失败，请重试')
        return
      }
      const body = (await res.json().catch(() => ({}))) as IpDetail
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      setIpDetail(body)
    } catch {
      if (aliveRef.current && seq === drawerSeqRef.current) setIpError('详情加载失败，请重试')
    } finally {
      if (aliveRef.current && seq === drawerSeqRef.current) setIpLoading(false)
    }
  }, [])

  const openPersonDrawer = useCallback(async (row: Row) => {
    const id = asString(row.id)
    const seq = ++drawerSeqRef.current
    setDrawerMode('person')
    setDrawerPerson(row)
    setDrawerFile(null)
    setDrawerIp(null)
    setIpDetail(null)
    setPersonDetail(null)
    setPersonError('')
    setPersonLoading(true)
    setDrawerOpen(true)
    if (id === '') {
      setPersonLoading(false)
      return
    }
    try {
      const res = await api(`/api/library/people/${encodeURIComponent(id)}`)
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      if (!res.ok) {
        setPersonError('详情加载失败，请重试')
        return
      }
      const body = (await res.json().catch(() => ({}))) as PersonDetail
      if (!aliveRef.current || seq !== drawerSeqRef.current) return
      setPersonDetail(body)
    } catch {
      if (aliveRef.current && seq === drawerSeqRef.current) setPersonError('详情加载失败，请重试')
    } finally {
      if (aliveRef.current && seq === drawerSeqRef.current) setPersonLoading(false)
    }
  }, [])

  const openPendingPath = useCallback(
    (files: Row[]) => {
      const wanted = pendingPathRef.current
      if (wanted === null) return
      pendingPathRef.current = null
      const row = files.find((item) => asString(item.path) === wanted)
      if (row !== undefined) {
        openFileDrawer(row)
        return
      }
      setNotice({ text: `文件不在索引里（可能已移出或改名）：${wanted}`, kind: 'warn' })
      openFileDrawer({ path: wanted, name: baseName(wanted) })
    },
    [openFileDrawer],
  )

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    const current = () => aliveRef.current && seq === loadSeqRef.current
    const resetData = () => {
      setSummary(null)
      setRows([])
      setIps([])
      setPeople([])
      setSelectedKeys([])
    }

    let cfg: ConfigResp = {}
    try {
      const res = await api('/api/config')
      if (!current()) return
      if (!res.ok) {
        setRoot('')
        setRootLost(true)
        setNotice({ text: '无法读取配置，请检查服务是否启动', kind: 'danger' })
        resetData()
        return
      }
      cfg = ((await res.json().catch(() => ({}))) as ConfigResp) ?? {}
      if (!current()) return
    } catch {
      if (!current()) return
      setRoot('')
      setRootLost(true)
      setNotice({ text: '无法读取配置，请检查服务是否启动', kind: 'danger' })
      resetData()
      return
    }

    const nextRoot =
      typeof cfg.resourceRoot === 'string'
        ? cfg.resourceRoot
        : typeof cfg.settings?.resourcePath === 'string'
          ? cfg.settings.resourcePath
          : ''
    setRoot(nextRoot)
    if (nextRoot === '') {
      setRootLost(true)
      setNotice({ text: NO_ROOT_NOTICE, kind: 'warn' })
      resetData()
      return
    }

    try {
      const res = await api('/api/library/summary')
      if (!current()) return
      if (!res.ok) {
        setRootLost(true)
        setNotice({ text: SUMMARY_LOST_NOTICE, kind: 'danger' })
        resetData()
        return
      }
      const summaryBody = (await res.json().catch(() => ({}))) as Summary
      if (!current()) return
      setSummary(summaryBody)
      setRootLost(false)
      setNotice(null)
    } catch {
      if (!current()) return
      setRootLost(true)
      setNotice({ text: SUMMARY_LOST_NOTICE, kind: 'danger' })
      resetData()
      return
    }

    const kw = keyword.trim()
    if (view === 'byPerson') {
      try {
        const q = new URLSearchParams({ role, keyword: kw, pageSize: '200' })
        const res = await api(`/api/library/people?${q.toString()}`)
        if (!current()) return
        if (!res.ok) {
          setPeople([])
          setSelectedKeys([])
          setNotice({ text: '人物列表加载失败，请重试', kind: 'danger' })
          return
        }
        const body = (await res.json().catch(() => ({}))) as ItemsResp
        if (!current()) return
        setPeople(Array.isArray(body.items) ? body.items : [])
        setRoleCounts(body.roleCounts ?? {})
        setSelectedKeys([])
      } catch {
        if (!current()) return
        setPeople([])
        setSelectedKeys([])
        setNotice({ text: '人物列表加载失败，请重试', kind: 'danger' })
      }
      return
    }

    if (view === 'byIp') {
      try {
        const q = new URLSearchParams({ keyword: kw, kind, view: 'byIp', page: '1', pageSize: '200' })
        const fq = new URLSearchParams({ keyword: kw, kind, pageSize: '1' })
        const [ipsRes, filesRes] = await Promise.all([
          api(`/api/library/ips?${q.toString()}`),
          api(`/api/library/files?${fq.toString()}`),
        ])
        if (!current()) return
        if (!ipsRes.ok) {
          setIps([])
          setNotice({ text: '作品列表加载失败，请重试', kind: 'danger' })
        } else {
          const body = (await ipsRes.json().catch(() => ({}))) as ItemsResp
          if (!current()) return
          setIps(Array.isArray(body.items) ? body.items : [])
        }
        if (filesRes.ok) {
          const body = (await filesRes.json().catch(() => ({}))) as ItemsResp
          if (!current()) return
          setCounts(body.counts ?? {})
        }
        setSelectedKeys([])
      } catch {
        if (!current()) return
        setIps([])
        setSelectedKeys([])
        setNotice({ text: '作品列表加载失败，请重试', kind: 'danger' })
      }
      return
    }

    try {
      const q = new URLSearchParams({ keyword: kw, kind, view: 'byFile', page: '1', pageSize: '200' })
      if (path !== '') q.set('path', path)
      const res = await api(`/api/library/files?${q.toString()}`)
      if (!current()) return
      if (!res.ok) {
        setRows([])
        setSelectedKeys([])
        setNotice({ text: '文件列表加载失败，请重试', kind: 'danger' })
        return
      }
      const body = (await res.json().catch(() => ({}))) as ItemsResp
      if (!current()) return
      const files = Array.isArray(body.items) ? body.items : []
      setRows(files)
      setCounts(body.counts ?? {})
      setSelectedKeys([])
      openPendingPath(files)
    } catch {
      if (!current()) return
      setRows([])
      setSelectedKeys([])
      setNotice({ text: '文件列表加载失败，请重试', kind: 'danger' })
    }
  }, [view, keyword, kind, role, path, openPendingPath])

  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    aliveRef.current = true
    void load()
    return () => {
      aliveRef.current = false
    }
  }, [load])

  const refreshImports = useCallback(async () => {
    if (!aliveRef.current) return
    const fn = window.keeper?.library?.importTasks
    if (typeof fn !== 'function') return
    try {
      const raw = await fn()
      const tasks = Array.isArray(raw) ? raw : []
      if (!aliveRef.current) return
      // 500ms 常开轮询：任务摘要没变就保留旧引用，避免整页重渲染
      setImportTasks((prev) => (sameImportTasks(prev, tasks) ? prev : tasks))
      const active = tasks.some((task) => ACTIVE_PHASES.includes(task.phase))
      if (active) {
        activeImportRef.current = true
        return
      }
      if (activeImportRef.current) {
        activeImportRef.current = false
        void loadRef.current()
      }
    } catch {
      // 桥调用失败不打断页面
    }
  }, [])

  // 500ms 固定节拍常开：卸载即停由 usePolling 的 cleanup 保证
  usePolling(
    async () => {
      await refreshImports()
    },
    500,
    true,
  )

  useEffect(() => {
    const onDrop = window.keeper?.library?.onDrop
    if (typeof onDrop !== 'function') return
    let off: (() => void) | void
    try {
      off = onDrop(() => {
        if (!aliveRef.current) return
        void refreshImports()
      })
    } catch {
      return
    }
    return () => {
      if (typeof off === 'function') {
        try {
          off()
        } catch {
          // 卸载时注销失败不影响页面
        }
      }
    }
  }, [refreshImports])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modal !== null) {
        // 与旧 ui.js:162-187 一致：Esc 取消、Enter 确认；对话框在最上层，不再处理背后页面的快捷键
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          cancelModal()
          return
        }
        if (event.key === 'Enter') {
          if (event.isComposing || event.keyCode === 229) return
          event.preventDefault()
          event.stopPropagation()
          submitModal()
        }
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        const input = searchRef.current
        if (input !== null) {
          input.focus()
          input.select()
        }
        return
      }
      if (event.key !== 'Escape') return
      if (drawerOpen) {
        if (selectedKeys.length > 0) {
          setSelectedKeys([])
          return
        }
        closeDrawer()
        return
      }
      if (selectedKeys.length > 0) {
        setSelectedKeys([])
        return
      }
      if (keyword !== '') setKeyword('')
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [modal, drawerOpen, selectedKeys, keyword, closeDrawer])

  const activeRows = view === 'byIp' ? ips : view === 'byPerson' ? people : rows
  const selectedRows = useMemo(() => {
    if (selectedKeys.length === 0) return []
    const picked = new Set(selectedKeys)
    return activeRows.filter((row) => picked.has(rowKey(row)))
  }, [activeRows, selectedKeys])

  const selectable = view !== 'byPerson'
  const selectedCount = selectedRows.length
  const selectedBytes = selectedRows.reduce((sum, row) => sum + (rawSize(row) ?? 0), 0)
  const showBulkBar = view !== 'byPerson' && selectedCount > 0
  const selectedIpIds = useMemo(
    () => (view === 'byIp' ? selectedRows.map((row) => asString(row.id)).filter((id) => id !== '') : []),
    [view, selectedRows],
  )

  const hasFilter = keyword.trim() !== '' || (view !== 'byPerson' && kind !== 'all') || (view === 'byPerson' && role !== 'all')
  const emptyText = useMemo(() => {
    if (activeRows.length > 0) return ''
    if (rootLost) return ROOT_LOST_TEXT
    if (hasFilter) {
      if (view === 'byPerson') return '没有符合条件的人物'
      if (view === 'byIp') return '没有符合条件的作品'
      return '没有符合条件的文件'
    }
    if (view === 'byPerson') return '还没有人物：在作品详情里补上演员 / 导演 / 角色后，这里就能按人查看'
    if (view === 'byIp') return '还没有作品：添加文件后会按名称自动归并'
    return '还没有内容，拖文件进来或点「添加文件」'
  }, [activeRows.length, rootLost, hasFilter, view])

  const drawerTitle =
    drawerMode === 'file'
      ? drawerFile !== null
        ? fileTitle(drawerFile)
        : ''
      : drawerMode === 'ip'
        ? asString(drawerIp?.title)
        : asString(drawerPerson?.name)
  const drawerSubtitle =
    drawerMode === 'file' ? asString(drawerFile?.path) : drawerMode === 'ip' ? asString(drawerIp?.id) : rolesText(drawerPerson?.roles)
  let drawerMeta = ''
  if (drawerMode === 'file' && drawerFile !== null) {
    drawerMeta = `${asString(drawerFile.kind)} · ${asString(drawerFile.format)} · ${fmtBytes(rawSize(drawerFile))} · ${asString(drawerFile.state)}`
  } else if (drawerMode === 'ip' && drawerIp !== null) {
    const ipKind = asString(drawerIp.kind)
    drawerMeta = `${IP_KIND_LABEL[ipKind] ?? ipKind} · 物料 ${asNumber(drawerIp.material_count)} · ${fmtBytes(rawSize(drawerIp))}`
  } else if (drawerMode === 'person' && drawerPerson !== null) {
    drawerMeta = `作品 ${asNumber(drawerPerson.work_count)}`
  }

  const showCredits = drawerMode === 'ip'
  const showMaterials = drawerMode === 'ip'
  const showWorks = drawerMode === 'person'
  const showActions = drawerMode === 'file' || drawerMode === 'ip'
  const showOrigin = drawerMode === 'ip'

  function changeView(next: View) {
    if (next === view) return
    setSelectedKeys([])
    setSearchParams({ view: next }, { replace: true })
  }

  function changeKind(next: string) {
    if (next === kind) return
    setSelectedKeys([])
    setKind(next)
  }

  function changeRole(next: string) {
    if (next === role) return
    setSelectedKeys([])
    setRole(next)
  }

  function changeKeyword(next: string) {
    setSelectedKeys([])
    setKeyword(next)
  }

  function openRow(row: Row) {
    if (view === 'byIp') void openIpDrawer(row)
    else if (view === 'byPerson') void openPersonDrawer(row)
    else openFileDrawer(row)
  }

  function confirmDialog(opts: ConfirmOpts): Promise<boolean> {
    return new Promise((resolve) => {
      setModal({
        kind: 'confirm',
        title: opts.title,
        message: opts.message,
        okText: opts.okText ?? '确定',
        danger: opts.danger === true,
        resolve,
      })
    })
  }

  function alertDialog(title: string, message: string): Promise<void> {
    return new Promise((resolve) => {
      setModal({ kind: 'alert', title, message, okText: '知道了', resolve })
    })
  }

  function creditDialog(title: string): Promise<{ role: string; name: string } | null> {
    return new Promise((resolve) => {
      setModal({ kind: 'credit', title, okText: '保存', role: 'actor', name: '', error: '', resolve })
    })
  }

  function cancelModal() {
    if (modal === null) return
    if (modal.kind === 'confirm') modal.resolve(false)
    else if (modal.kind === 'credit') modal.resolve(null)
    else modal.resolve()
    setModal(null)
  }

  function submitModal() {
    if (modal === null) return
    if (modal.kind === 'credit') {
      const name = modal.name.trim()
      if (name === '') {
        setModal({ ...modal, error: '请填写姓名' })
        return
      }
      modal.resolve({ role: modal.role, name })
      setModal(null)
      return
    }
    if (modal.kind === 'confirm') modal.resolve(true)
    else modal.resolve()
    setModal(null)
  }

  async function openInShell(target: string) {
    const openPath = window.keeper?.shell?.openPath
    try {
      if (typeof openPath === 'function') {
        const ok = await openPath(target)
        if (!ok) showToast('没能打开目录，请检查路径是否还存在', 'error')
        return
      }
      const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
      if (clipboard !== undefined && typeof clipboard.writeText === 'function') {
        await clipboard.writeText(target)
        showToast('已复制路径', 'ok')
        return
      }
      showToast('当前环境不能打开目录', 'warn')
    } catch {
      showToast('没能打开目录，请检查路径是否还存在', 'error')
    }
  }

  async function reselectRoot() {
    const pick = window.keeper?.file?.pickFolder
    if (typeof pick !== 'function') {
      setNotice({ text: '当前环境不支持系统选择器，请在概览页重新选择目录', kind: 'warn' })
      return
    }
    let picked: string | null = null
    try {
      picked = await pick()
    } catch {
      setNotice({ text: '无法打开系统选择器，请重试', kind: 'danger' })
      return
    }
    if (typeof picked !== 'string' || picked === '') {
      setNotice({ text: '已取消选择目录', kind: 'info' })
      return
    }
    try {
      const res = await api('/api/config/resource-root', {
        method: 'POST',
        body: JSON.stringify({ path: picked }),
      })
      const body = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        setNotice({ text: body.message ?? '目录保存失败，请重试', kind: 'danger' })
        return
      }
      setRootLost(false)
      setNotice(null)
      await loadRef.current()
    } catch {
      setNotice({ text: '目录保存失败，请重试', kind: 'danger' })
    }
  }

  async function handleAddFile() {
    const bridge = window.keeper
    const pick = bridge?.file?.pickFiles
    if (typeof pick !== 'function') {
      setNotice({ text: '把文件拖进资源页，或直接放进资源目录的 media 子目录', kind: 'warn' })
      return
    }
    try {
      const paths = await pick()
      if (!Array.isArray(paths) || paths.length === 0) return
      setNotice(null)
      const importFiles = bridge?.library?.importFiles
      if (typeof importFiles !== 'function') {
        setNotice({ text: '导入失败：导入服务没有响应', kind: 'danger' })
        return
      }
      const task = await importFiles(paths)
      if (task === null || task === undefined) {
        setNotice({ text: '导入失败：导入服务没有响应', kind: 'danger' })
        return
      }
      await refreshImports()
    } catch {
      setNotice({ text: '导入失败，请稍后重试', kind: 'danger' })
    }
  }

  function handleOpenSelectedDir() {
    if (view !== 'byFile') return
    const first = selectedRows[0]
    if (first === undefined) return
    const target = asString(first.path)
    if (target === '') return
    void openInShell(resolveAbs(root, target))
  }

  function handleDrawerOpen() {
    let target = ''
    if (drawerMode === 'file' && drawerFile !== null) {
      target = asString(drawerFile.path)
    } else if (drawerMode === 'ip') {
      const firstMaterial = (ipDetail?.materials ?? []).find((m) => asString(m.path) !== '')
      target = asString(firstMaterial?.path)
    }
    if (target === '') return
    void openInShell(resolveAbs(root, dirOfRel(target)))
  }

  async function deletePaths(paths: string[], successText: string) {
    if (paths.length === 0) return
    try {
      const res = await api('/api/library/delete', {
        method: 'POST',
        body: JSON.stringify({ paths }),
      })
      if (!res.ok) {
        await alertDialog('删除失败', '删除请求没有成功，磁盘文件未改动，请稍后重试。')
        return
      }
      const body = (await res.json().catch(() => ({}))) as { failures?: unknown[] }
      await loadRef.current()
      if (Array.isArray(body.failures) && body.failures.length > 0) {
        await alertDialog('删除未完成', `有 ${body.failures.length} 项删除失败，可重试`)
      } else {
        showToast(successText)
      }
    } catch {
      await alertDialog('删除失败', '删除请求没有成功，磁盘文件未改动，请稍后重试。')
    }
  }

  async function handleDelete() {
    const selected = selectedRows
    if (selected.length === 0) return

    if (view === 'byIp') {
      const paths: string[] = []
      for (const ip of selected) {
        const id = asString(ip.id)
        if (id === '') continue
        try {
          const res = await api(`/api/library/ip/${encodeURIComponent(id)}`)
          if (!res.ok) continue
          const detail = (await res.json().catch(() => ({}))) as IpDetail
          for (const material of detail.materials ?? []) {
            const materialPath = asString(material.path)
            if (materialPath !== '') paths.push(materialPath)
          }
        } catch {
          // 单个作品详情失败时继续处理其它作品
        }
      }
      if (paths.length === 0) {
        await alertDialog('没有可删的物料', '选中的作品没有物料可删，作品记录会保留')
        return
      }
      const ok = await confirmDialog({
        title: '删除整个作品',
        message: `删除 ${selected.length} 个作品下的 ${paths.length} 个文件？\n会同时删除磁盘文件，不可撤销。`,
        okText: '删除',
        danger: true,
      })
      if (!ok) return
      await deletePaths(paths, `已删除 ${paths.length} 个文件`)
      return
    }

    const rowsSelected = selected
    const bytes = rowsSelected.reduce((sum, row) => sum + (rawSize(row) ?? 0), 0)
    const ok = await confirmDialog({
      title: '删除文件',
      message: `删除 ${rowsSelected.length} 项（合计 ${fmtBytes(bytes)}）？\n会同时删除磁盘文件，不可撤销。`,
      okText: '删除',
      danger: true,
    })
    if (!ok) return
    const paths = rowsSelected.map((row) => asString(row.path)).filter((item) => item !== '')
    await deletePaths(paths, `已删除 ${rowsSelected.length} 项 · ${fmtBytes(bytes)}`)
  }

  async function handleRebuild() {
    if (rebuilding) return
    const ok = await confirmDialog({
      title: '重建索引',
      message: '会重新归并作品并重建分片，期间统计与列表可能短暂变化。继续？',
      okText: '重建',
    })
    if (!ok) return
    setRebuilding(true)
    let success = false
    try {
      const res = await api('/api/library/rebuild-shards', { method: 'POST', body: '{}' })
      if (!res.ok) {
        await alertDialog('重建失败', '索引没有重建，请稍后重试。')
        return
      }
      showToast('索引已重建')
      success = true
    } catch {
      await alertDialog('重建失败', '索引没有重建，请稍后重试。')
    } finally {
      setRebuilding(false)
    }
    if (success) await loadRef.current()
  }

  const refreshDeepSeekStatus = useCallback(async () => {
    try {
      const res = await api('/api/settings/deepseek')
      if (!aliveRef.current || !res.ok) return
      const body = (await res.json().catch(() => ({}))) as { configured?: boolean }
      if (aliveRef.current) setDeepseekConfigured(body.configured === true)
    } catch {
      // 状态读取失败保持禁用，不影响页面
    }
  }, [])

  useEffect(() => {
    void refreshDeepSeekStatus()
    const onFocus = () => {
      void refreshDeepSeekStatus()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshDeepSeekStatus])

  async function handleStartIncrementalSync() {
    if (syncBusy !== null) return
    if (!deepseekConfigured) {
      await alertDialog('尚未配置 DeepSeek', '请先到「设置」页配置 DeepSeek API Key 再同步。')
      return
    }
    setSyncBusy('incremental')
    try {
      const res = await api('/api/library/deepseek-sync/start', {
        method: 'POST',
        body: JSON.stringify({ mode: 'incremental' }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (body.error === 'not_configured') setDeepseekConfigured(false)
        if (body.error === 'E_SYNC_RUNNING') {
          showToast('已有同步任务在运行')
          navigate('/ip-sync')
          return
        }
        await alertDialog('无法开始同步', body.message ?? '同步没有开始，请稍后重试。')
        return
      }
      navigate('/ip-sync')
    } catch {
      await alertDialog('无法开始同步', '同步没有开始，请稍后重试。')
    } finally {
      setSyncBusy(null)
    }
  }

  async function handleStartFullSync() {
    if (syncBusy !== null) return
    if (!deepseekConfigured) {
      await alertDialog('尚未配置 DeepSeek', '请先到「设置」页配置 DeepSeek API Key 再同步。')
      return
    }
    setSyncBusy('full')
    try {
      const previewRes = await api('/api/library/deepseek-sync/preview', {
        method: 'POST',
        body: JSON.stringify({ mode: 'full' }),
      })
      const preview = (await previewRes.json().catch(() => ({}))) as {
        message?: string
        objects?: number
        roots?: number
        episodes?: number
        unboundFiles?: number
        estimatedBatches?: { classify: number; detail: number }
        estimatedTokens?: { min: number; max: number }
      }
      if (!previewRes.ok) {
        await alertDialog('无法预览同步范围', preview.message ?? '预览失败，请稍后重试。')
        return
      }
      const batches = preview.estimatedBatches
      const tokens = preview.estimatedTokens
      const ok = await confirmDialog({
        title: '重新同步所有 IP 信息',
        message:
          `将重新向 DeepSeek 查询并覆盖现有 IP 信息。\n` +
          `对象 ${preview.objects ?? 0} 个（作品 ${preview.roots ?? 0} · 单集 ${preview.episodes ?? 0}），其中未绑定文件 ${preview.unboundFiles ?? 0} 个。\n` +
          `预计请求 ${(batches?.classify ?? 0) + (batches?.detail ?? 0)} 批（分类 ${batches?.classify ?? 0} · 详情 ${batches?.detail ?? 0}），token 量级约 ${tokens?.min ?? 0}~${tokens?.max ?? 0}。\n` +
          '耗时可能较长且会消耗 token，确认继续？',
        okText: '确认重新同步',
      })
      if (!ok) return
      const res = await api('/api/library/deepseek-sync/start', {
        method: 'POST',
        body: JSON.stringify({ mode: 'full' }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (body.error === 'not_configured') setDeepseekConfigured(false)
        if (body.error === 'E_SYNC_RUNNING') {
          showToast('已有同步任务在运行')
          navigate('/ip-sync')
          return
        }
        await alertDialog('无法开始同步', body.message ?? '同步没有开始，请稍后重试。')
        return
      }
      navigate('/ip-sync')
    } catch {
      await alertDialog('无法开始同步', '同步没有开始，请稍后重试。')
    } finally {
      setSyncBusy(null)
    }
  }

  async function handleResyncIps(ipIds: string[], title: string, message: string) {
    if (syncBusy !== null) return
    const ids = ipIds.map((id) => id.trim()).filter((id) => id !== '')
    if (ids.length === 0) {
      await alertDialog('无法重新同步', '请先勾选要重新同步的 IP。')
      return
    }
    if (!deepseekConfigured) {
      await alertDialog('尚未配置 DeepSeek', '请先到「设置」页配置 DeepSeek API Key 再同步。')
      return
    }
    const ok = await confirmDialog({
      title,
      message: `${message}\n将重新向 DeepSeek 查询并覆盖 IP 信息，会消耗 token。确认继续？`,
      okText: '确认重新同步',
    })
    if (!ok) return
    setSyncBusy('resync')
    try {
      const res = await api('/api/library/deepseek-sync/start-selected', {
        method: 'POST',
        body: JSON.stringify({ ipIds: ids }),
      })
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (body.error === 'not_configured') setDeepseekConfigured(false)
        if (body.error === 'E_SYNC_RUNNING') {
          showToast('已有同步任务在运行')
          navigate('/ip-sync')
          return
        }
        await alertDialog('无法开始同步', body.message ?? '同步没有开始，请稍后重试。')
        return
      }
      setSelectedKeys([])
      navigate('/ip-sync')
    } catch {
      await alertDialog('无法开始同步', '同步没有开始，请稍后重试。')
    } finally {
      setSyncBusy(null)
    }
  }

  async function handleDownloadSubtitles(ipIds: string[], title: string, source: 'row' | 'batch') {
    if (subtitleBusy !== null) return
    const ids = [...new Set(ipIds.map((id) => id.trim()).filter((id) => id !== ''))]
    if (ids.length === 0) {
      await alertDialog('无法下载字幕', '请先勾选要下载字幕的 IP。')
      return
    }
    if (source === 'batch') {
      const ok = await confirmDialog({
        title,
        message: `将为选中的 ${ids.length} 个 IP 搜索并下载中文字幕，可能写入资源目录并消耗字幕源配额。确认继续？`,
        okText: '开始下载',
      })
      if (!ok) return
    }
    setSubtitleBusy({ ids, source })
    try {
      const res = await api('/api/crawler/subtitle-jobs', {
        method: 'POST',
        body: JSON.stringify({ ipIds: ids }),
      })
      const body = (await res.json().catch(() => ({}))) as SubtitleEnqueueResp
      if (!res.ok) {
        const msg =
          body.error === 'E_SIDECAR_DOWN'
            ? '抓取服务未启动，请稍后重试或重启应用。'
            : (body.message ?? '字幕下载请求失败，请稍后重试。')
        await alertDialog('字幕下载失败', msg)
        return
      }
      const summary = summarizeSubtitleResponse(body)
      if (summary.bound > 0) {
        showToast(summary.text)
        void load()
      } else {
        await alertDialog('字幕下载结果', summary.text)
      }
    } catch {
      await alertDialog('字幕下载失败', '字幕下载请求没有成功，请稍后重试。')
    } finally {
      setSubtitleBusy(null)
    }
  }

  async function handleDrawerRemove() {
    if (drawerMode !== 'file' || drawerFile === null) return
    const target = asString(drawerFile.path)
    if (target === '') return
    const ok = await confirmDialog({
      title: '从库中移除',
      message: `把 ${baseName(target)} 从库里移除？\n只删索引，不删磁盘文件。`,
      okText: '移除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api('/api/library/remove-from-index', {
        method: 'POST',
        body: JSON.stringify({ paths: [target] }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        await alertDialog('移除失败', body.message ?? '索引没有移除，请稍后重试。')
        return
      }
      closeDrawer()
      await loadRef.current()
    } catch {
      await alertDialog('移除失败', '索引没有移除，请稍后重试。')
    }
  }

  async function handleAddCredit() {
    if (drawerMode !== 'ip' || drawerIp === null) return
    const ipId = asString(drawerIp.id)
    if (ipId === '') return
    const values = await creditDialog('添加人物')
    if (values === null) return
    try {
      const res = await api('/api/library/credits', {
        method: 'POST',
        body: JSON.stringify({ ipId, name: values.name, role: values.role }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        await alertDialog('保存失败', body.error === 'E_IP_NOT_FOUND' ? '这个作品已不存在' : '保存失败，请重试')
        return
      }
      if (drawerIp !== null) await openIpDrawer(drawerIp)
    } catch {
      await alertDialog('保存失败', '保存失败，请重试')
    }
  }

  async function handleRemoveCredit(credit: CreditRow) {
    if (drawerMode !== 'ip' || drawerIp === null) return
    const ipId = asString(drawerIp.id)
    const personId = asString(credit.person_id ?? (credit as { personId?: unknown }).personId)
    const creditRole = asString(credit.role)
    const name = asString(credit.name) || '这条人物关系'
    if (ipId === '' || personId === '') return
    const ok = await confirmDialog({
      title: '移除人物',
      message: `把「${name}」从这个作品里移除？只删这段关系，不影响资源文件。`,
      okText: '移除',
      danger: true,
    })
    if (!ok) return
    try {
      const res = await api(
        `/api/library/credits?ipId=${encodeURIComponent(ipId)}&personId=${encodeURIComponent(personId)}&role=${encodeURIComponent(creditRole)}`,
        { method: 'DELETE' },
      )
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        await alertDialog('移除失败', body.message ?? '关系可能已不存在，请重开抽屉后再试。')
        return
      }
      showToast('已移除')
      if (drawerIp !== null) await openIpDrawer(drawerIp)
    } catch {
      await alertDialog('移除失败', '关系可能已不存在，请重开抽屉后再试。')
    }
  }

  const ipCredits = ipDetail?.credits ?? []
  const ipMaterials = ipDetail?.materials ?? []
  const ipInfo = drawerMode === 'ip' ? (ipDetail?.ip ?? null) : null
  const ipTags = Array.isArray(ipInfo?.tags) ? ipInfo.tags : []
  const personWorks = personDetail?.works ?? []

  const columns: TableColumnsType<Row> =
    view === 'byIp'
      ? [
          {
            title: '作品名',
            key: 'title',
            render: (_: unknown, row: Row) => (
              <NameCell title={asString(row.title)} year={row.year} meta={asString(row.id)} poster={row.poster} />
            ),
          },
          {
            title: '类型',
            key: 'kind',
            render: (_: unknown, row: Row) => (
              <Tag color="cyan">{IP_KIND_LABEL[asString(row.kind)] ?? asString(row.kind)}</Tag>
            ),
          },
          {
            title: '物料数',
            key: 'material_count',
            align: 'right',
            className: 'num',
            render: (_: unknown, row: Row) => asNumber(row.material_count),
          },
          {
            title: '时长',
            key: 'duration',
            align: 'right',
            className: 'num',
            render: (_: unknown, row: Row) => fmtDuration(row.duration_seconds),
          },
          {
            title: '大小',
            key: 'size',
            align: 'right',
            className: 'num',
            render: (_: unknown, row: Row) => fmtBytes(rawSize(row)),
          },
          {
            title: '更新时间',
            key: 'updated_at',
            render: (_: unknown, row: Row) => fmtTime(row.updated_at),
          },
          {
            title: '操作',
            key: 'actions',
            render: (_: unknown, row: Row) => {
              const ipId = asString(row.id)
              const title = asString(row.title)
              return (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-open-ip={ipId}
                    onClick={() => void openIpDrawer(row)}
                  >
                    查看
                  </Button>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-resync-ip={ipId}
                    disabled={!deepseekConfigured || syncBusy !== null || ipId === ''}
                    title={
                      deepseekConfigured ? '重新查询并覆盖该 IP 的信息' : '请先在设置页配置 DeepSeek API Key'
                    }
                    onClick={() =>
                      void handleResyncIps(
                        [ipId],
                        `重新同步「${title}」`,
                        `将重新查询并覆盖「${title}」的 IP 信息。`,
                      )
                    }
                  >
                    重新同步
                  </Button>
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-subtitle-ip={ipId}
                    disabled={subtitleBusy !== null || ipId === ''}
                    title="搜索并下载该 IP 的中文字幕"
                    onClick={() => void handleDownloadSubtitles([ipId], `为「${title}」下载字幕`, 'row')}
                  >
                    {subtitleBusy?.source === 'row' && subtitleBusy.ids.includes(ipId) ? '下载中…' : '下载字幕'}
                  </Button>
                </div>
              )
            },
          },
        ]
      : view === 'byPerson'
        ? [
            {
              title: '人物',
              key: 'name',
              render: (_: unknown, row: Row) => <NameCell title={asString(row.name)} />,
            },
            {
              title: '身份',
              key: 'roles',
              render: (_: unknown, row: Row) => <RoleBadges roles={row.roles} />,
            },
            {
              title: '作品数',
              key: 'work_count',
              align: 'right',
              className: 'num',
              render: (_: unknown, row: Row) => asNumber(row.work_count),
            },
            {
              title: '更新时间',
              key: 'updated_at',
              render: (_: unknown, row: Row) => fmtTime(row.updated_at),
            },
            {
              title: '操作',
              key: 'actions',
              render: (_: unknown, row: Row) => (
                <Button
                  size="small"
                  autoInsertSpace={false}
                  data-open-person={asString(row.id)}
                  onClick={() => void openPersonDrawer(row)}
                >
                  查看
                </Button>
              ),
            },
          ]
        : [
            {
              title: '文件名',
              key: 'name',
              render: (_: unknown, row: Row) => <NameCell title={fileTitle(row)} meta={asString(row.path)} />,
            },
            {
              title: '类型',
              key: 'kind',
              render: (_: unknown, row: Row) => <Tag color="cyan">{asString(row.kind)}</Tag>,
            },
            {
              title: '语言',
              key: 'lang',
              render: (_: unknown, row: Row) => (asString(row.lang) !== '' ? asString(row.lang) : '—'),
            },
            {
              title: '大小',
              key: 'size',
              align: 'right',
              className: 'num',
              render: (_: unknown, row: Row) => fmtBytes(rawSize(row)),
            },
            {
              title: '时长',
              key: 'duration',
              align: 'right',
              className: 'num',
              render: (_: unknown, row: Row) => fmtDuration(row.duration_seconds),
            },
            {
              title: '状态',
              key: 'state',
              render: (_: unknown, row: Row) => <StatusBadge row={row} />,
            },
            {
              title: '角色',
              key: 'role',
              render: (_: unknown, row: Row) => asString(row.role),
            },
            {
              title: '操作',
              key: 'actions',
              render: (_: unknown, row: Row) =>
                filePlayKind(row) !== null ? (
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-play-path={asString(row.path)}
                    onClick={() => startPlay(row)}
                  >
                    播放
                  </Button>
                ) : (
                  <span className="meta">—</span>
                ),
            },
          ]

  const importSummary = summarizeImportProgress(importTasks)

  return (
    <div
      data-testid="page.library"
      style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
    >
      <div className="main" data-testid="library.main">
        <header className="topbar">
          <div>
            <h1>资源管理</h1>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className="upload-indicator"
              data-testid="library.imports"
              title="打开上传中心"
              onClick={() => navigate('/uploads')}
            >
              <span className="upload-indicator-text" data-testid="library.imports-list">
                {importSummary.activeCount > 0
                  ? `${importSummary.onlyRepackaging ? '重封装中' : '上传中'} ${importSummary.activeCount} 个 · ${importSummary.percent}%`
                  : importTasks.length > 0
                    ? `上传中心 · ${importTasks.length} 条记录`
                    : '上传中心'}
              </span>
              <span className="upload-indicator-bar" aria-hidden="true">
                <i
                  style={{
                    width: `${
                      importSummary.activeCount > 0 ? importSummary.percent : importTasks.length > 0 ? 100 : 0
                    }%`,
                  }}
                />
              </span>
            </button>
            <Button
              autoInsertSpace={false}
              data-testid="library.rebuild"
              disabled={rebuilding}
              onClick={() => void handleRebuild()}
            >
              {rebuilding ? '重建中…' : '重建索引'}
            </Button>
            <Button
              autoInsertSpace={false}
              data-testid="library.deepseek-incremental"
              disabled={!deepseekConfigured || syncBusy !== null}
              title={deepseekConfigured ? '只同步未成功或需重试的 IP 信息' : '请先在设置页配置 DeepSeek API Key'}
              onClick={() => void handleStartIncrementalSync()}
            >
              {syncBusy === 'incremental' ? '同步中…' : '增量同步所有IP信息'}
            </Button>
            <Button
              autoInsertSpace={false}
              data-testid="library.deepseek-full"
              disabled={!deepseekConfigured || syncBusy !== null}
              title={deepseekConfigured ? '重新查询并覆盖所有 IP 信息' : '请先在设置页配置 DeepSeek API Key'}
              onClick={() => void handleStartFullSync()}
            >
              {syncBusy === 'full' ? '同步中…' : '重新同步所有IP信息'}
            </Button>
            <Button
              type="primary"
              autoInsertSpace={false}
              data-testid="library.add-file"
              onClick={() => void handleAddFile()}
            >
              添加文件
            </Button>
          </div>
        </header>

        <div className="notice-wrap" data-testid="library.notice" role="status">
          {notice !== null ? (
            <Alert
              type={notice.kind === 'danger' ? 'error' : notice.kind === 'warn' ? 'warning' : 'info'}
              showIcon
              message={notice.text}
            />
          ) : null}
        </div>

        <div className="stats row" data-testid="library.stats-library">
          <Card className="stat">
            <Statistic title="已用" value={fmtBytes(summary?.usedBytes)} />
            <div className="hint">资源目录占用</div>
          </Card>
          <Card className="stat">
            <Statistic title="可释放" value={fmtBytes(summary?.reclaimableBytes)} />
            <div className="hint">孤立与重复</div>
          </Card>
          <Card className="stat cyan">
            <Statistic title="作品" value={summary?.ipCount ?? 0} />
            <div className="hint">可播放作品</div>
          </Card>
          <Card className="stat">
            <Statistic title="文件" value={summary?.fileCount ?? 0} />
            <div className="hint">已进索引</div>
          </Card>
        </div>

        <div className="toolbar">
          <label className="search">
            <Input
              ref={searchRef}
              type="search"
              data-testid="library.search"
              placeholder="搜作品名或文件名"
              value={keyword}
              onChange={(event) => changeKeyword(event.target.value)}
            />
            <span className="kbd">Ctrl+F</span>
          </label>
          <div className="chips" data-testid="library.kind-chips" hidden={view === 'byPerson'}>
            {KIND_FILTERS.map((value) => (
              <Tag.CheckableTag
                key={value}
                checked={kind === value}
                data-value={value}
                onChange={() => changeKind(value)}
              >
                {KIND_LABEL[value]}
                {counts !== null ? (
                  <>
                    {' '}
                    <b>{counts[value] ?? 0}</b>
                  </>
                ) : null}
              </Tag.CheckableTag>
            ))}
          </div>
          <Segmented
            className="seg"
            data-testid="library.view-chips"
            value={view}
            options={VIEWS.map((item) => ({ label: VIEW_LABEL[item], value: item }))}
            onChange={(value) => changeView(value as View)}
          />
          <span className="meta" data-testid="library.view">
            {VIEW_LABEL[view]}
          </span>
        </div>

        <div className="toolbar" data-testid="library.role-bar" hidden={view !== 'byPerson'}>
          <span className="meta">身份</span>
          <div className="chips" data-testid="library.role-chips">
            {ROLE_FILTERS.map((value) => (
              <Tag.CheckableTag
                key={value}
                checked={role === value}
                data-value={value}
                onChange={() => changeRole(value)}
              >
                {value === 'all' ? '全部' : ROLE_LABEL[value]}
                {roleCounts !== null ? (
                  <>
                    {' '}
                    <b>{roleCounts[value] ?? 0}</b>
                  </>
                ) : null}
              </Tag.CheckableTag>
            ))}
          </div>
        </div>

        <div className="tablewrap">
          <div data-testid="library.table-library">
            <Table<Row>
              rowKey={(row) => rowKey(row)}
              columns={columns}
              dataSource={activeRows}
              pagination={false}
              locale={{ emptyText: null }}
              rowSelection={
                selectable
                  ? {
                      selectedRowKeys: selectedKeys,
                      onChange: (keys) =>
                        setSelectedKeys(keys.map((key) => String(key)).filter((key) => key !== '')),
                      columnWidth: 28,
                    }
                  : undefined
              }
              onRow={(row) =>
                ({
                  'data-row-id': rowKey(row),
                  onDoubleClick: () => openRow(row),
                }) as HTMLAttributes<HTMLTableRowElement>
              }
            />
          </div>
          <div className="empty" data-testid="library.empty" hidden={activeRows.length > 0}>
            <Empty image={false} description={emptyText} />
          </div>
          {rootLost ? (
            <div style={{ textAlign: 'center', paddingBottom: 20 }}>
              <Button
                type="primary"
                autoInsertSpace={false}
                data-testid="library.reselect"
                onClick={() => void reselectRoot()}
              >
                重新选择目录
              </Button>
            </div>
          ) : null}
        </div>

        <div className={`selbar${selectedCount > 0 ? ' on' : ''}`} data-testid="library.selection">
          <span data-testid="library.selection-text">
            已选 {selectedCount} 项 · 合计 {fmtBytes(selectedBytes)}
          </span>
          {showBulkBar ? (
            <span className="meta" data-testid="library.bulk-bar">
              批量操作
            </span>
          ) : null}
          <div className="grow">
            {view === 'byIp' ? (
              <Button
                size="small"
                autoInsertSpace={false}
                data-testid="library.resync-selected"
                disabled={!deepseekConfigured || syncBusy !== null || selectedIpIds.length === 0}
                title={
                  deepseekConfigured
                    ? '重新查询并覆盖选中 IP 的信息'
                    : '请先在设置页配置 DeepSeek API Key'
                }
                onClick={() =>
                  void handleResyncIps(
                    selectedIpIds,
                    '重新同步选中 IP 信息',
                    `将重新同步选中的 ${selectedIpIds.length} 个 IP。`,
                  )
                }
              >
                {syncBusy === 'resync' ? '同步中…' : '重新同步选中'}
              </Button>
            ) : null}
            {view === 'byIp' ? (
              <Button
                size="small"
                autoInsertSpace={false}
                data-testid="library.subtitle-selected"
                disabled={subtitleBusy !== null || selectedIpIds.length === 0}
                title="为选中的 IP 搜索并下载中文字幕"
                onClick={() => void handleDownloadSubtitles(selectedIpIds, '下载字幕（批量）', 'batch')}
              >
                {subtitleBusy?.source === 'batch' ? '下载中…' : '下载字幕选中'}
              </Button>
            ) : null}
            <Button
              size="small"
              autoInsertSpace={false}
              data-testid="library.open-dir"
              disabled={view !== 'byFile'}
              title={view === 'byFile' ? '' : '切到「按文件」后才能打开所在目录'}
              onClick={handleOpenSelectedDir}
            >
              打开所在目录
            </Button>
            <Button
              size="small"
              autoInsertSpace={false}
              danger
              data-testid="library.delete"
              onClick={() => void handleDelete()}
            >
              删除
            </Button>
            <Button
              size="small"
              autoInsertSpace={false}
              data-testid="library.clear"
              onClick={() => setSelectedKeys([])}
            >
              取消
            </Button>
          </div>
        </div>

        <Drawer
          open={drawerOpen}
          onClose={closeDrawer}
          forceRender
          keyboard={false}
          maskClosable={false}
          width={420}
          closable={false}
          title={
            drawerTitle === '' && drawerSubtitle === '' ? undefined : (
              <div>
                <div>{drawerTitle}</div>
                {drawerSubtitle !== '' ? <div className="meta">{drawerSubtitle}</div> : null}
              </div>
            )
          }
          extra={
            <Button size="small" autoInsertSpace={false} onClick={closeDrawer}>
              关闭
            </Button>
          }
        >
          <div className={drawerOpen ? 'drawer-panel on' : 'drawer-panel'} data-testid="library.drawer">
            <div data-testid="library.file-drawer" hidden={!(drawerOpen && drawerMode === 'file')}>
              {drawerFile !== null ? (
                <div className="dsec">
                  <h4>文件</h4>
                  <div className="name">{fileTitle(drawerFile)}</div>
                  <div className="meta">{asString(drawerFile.path)}</div>
                </div>
              ) : null}
            </div>
            <div className="dsec">
              <h4>信息</h4>
              {drawerMode === 'ip' && asString(ipDetail?.ip?.poster) !== '' ? (
                <CoverImage poster={ipDetail?.ip?.poster} alt={drawerTitle} size="drawer" />
              ) : null}
              <p className="meta" data-testid="library.drawer-meta">
                {drawerMeta}
              </p>
              {ipInfo !== null ? (
                <div data-testid="library.drawer-ip-info" style={{ marginTop: 8 }}>
                  {ipInfo.year ? <p className="meta">年份：{ipInfo.year}</p> : null}
                  {asString(ipInfo.foreignName) !== '' ? (
                    <p className="meta">外文名：{asString(ipInfo.foreignName)}</p>
                  ) : null}
                  {asString(ipInfo.airDate) !== '' ? <p className="meta">首播：{asString(ipInfo.airDate)}</p> : null}
                  {ipTags.length > 0 ? (
                    <div className="chips" data-testid="library.drawer-tags" style={{ margin: '6px 0' }}>
                      {ipTags.map((tag) => (
                        <Tag key={tag}>{tag}</Tag>
                      ))}
                    </div>
                  ) : null}
                  {asString(ipInfo.overview) !== '' ? (
                    <p data-testid="library.drawer-overview" style={{ whiteSpace: 'pre-wrap' }}>
                      {asString(ipInfo.overview)}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="dsec" data-testid="library.sec-credits" hidden={!showCredits}>
              <h4>人物</h4>
              <div data-testid="library.drawer-credits">
                {drawerMode === 'ip' ? (
                  ipLoading ? (
                    <p className="meta">加载中…</p>
                  ) : ipError !== '' ? (
                    <Alert type="error" showIcon message={ipError} />
                  ) : ipCredits.length === 0 ? (
                    <Empty image={false} description="还没有人物关系" />
                  ) : (
                    ipCredits.map((credit, index) => (
                      <div
                        className="mrow"
                        key={`${asString(credit.person_id)}-${asString(credit.role)}-${index}`}
                      >
                        <Tag>{ROLE_LABEL[asString(credit.role)] ?? asString(credit.role)}</Tag>
                        <span>{asString(credit.name)}</span>
                        {asString(credit.character_name) !== '' ? (
                          <span className="meta">饰 {asString(credit.character_name)}</span>
                        ) : null}
                        <Button
                          type="link"
                          danger
                          size="small"
                          autoInsertSpace={false}
                          data-remove-credit={asString(credit.person_id)}
                          data-role={asString(credit.role)}
                          onClick={() => void handleRemoveCredit(credit)}
                        >
                          移除
                        </Button>
                      </div>
                    ))
                  )
                ) : null}
              </div>
              <Button
                size="small"
                autoInsertSpace={false}
                data-testid="library.add-credit"
                hidden={drawerMode !== 'ip'}
                onClick={() => void handleAddCredit()}
              >
                添加人物
              </Button>
            </div>
            <div className="dsec" data-testid="library.sec-materials" hidden={!showMaterials}>
              <h4>物料</h4>
              <div data-testid="library.drawer-materials">
                {drawerMode === 'ip' ? (
                  ipLoading ? (
                    <p className="meta">加载中…</p>
                  ) : ipError !== '' ? (
                    <Alert type="error" showIcon message={ipError} />
                  ) : ipMaterials.length === 0 ? (
                    <Empty image={false} description="这个作品还没有物料" />
                  ) : (
                    ipMaterials.map((material, index) => (
                      <div className="mrow" key={`${asString(material.path)}-${index}`}>
                        <div>
                          <NameCell title={fileTitle(material)} meta={asString(material.path)} />
                        </div>
                        <span className="grow">
                          {fmtBytes(rawSize(material))} · {fmtDuration(material.duration_seconds)}
                        </span>
                        {filePlayKind(material) !== null ? (
                          <Button
                            size="small"
                            autoInsertSpace={false}
                            data-play-material={asString(material.path)}
                            onClick={() =>
                              startPlay(material, asString(ipInfo?.id ?? drawerIp?.id))
                            }
                          >
                            播放
                          </Button>
                        ) : null}
                      </div>
                    ))
                  )
                ) : null}
              </div>
            </div>
            <div className="dsec" data-testid="library.sec-origin" hidden={!showOrigin}>
              <h4>原著</h4>
              <div data-testid="library.drawer-origin">
                {drawerMode === 'ip' && ipDetail?.origin ? (
                  <>
                    <div className="name">
                      {asString(ipDetail.origin.title)}
                      {ipDetail.origin.year ? ` (${ipDetail.origin.year})` : ''}
                    </div>
                    <div className="meta">作者：{(ipDetail.origin.authors ?? []).join(' / ') || '未知'}</div>
                    {asString(ipDetail.origin.overview) !== '' ? (
                      <p className="meta">{asString(ipDetail.origin.overview)}</p>
                    ) : null}
                  </>
                ) : (
                  <p className="meta">暂无原著信息</p>
                )}
              </div>
            </div>
            <div className="dsec" data-testid="library.sec-works" hidden={!showWorks}>
              <h4>作品</h4>
              <div data-testid="library.drawer-works">
                {drawerMode === 'person' ? (
                  personLoading ? (
                    <p className="meta">加载中…</p>
                  ) : personError !== '' ? (
                    <Alert type="error" showIcon message={personError} />
                  ) : personWorks.length === 0 ? (
                    <Empty image={false} description="还没有作品" />
                  ) : (
                    personWorks.map((work, index) => (
                      <div className="mrow" key={`${asString(work.id)}-${index}`}>
                        <div>
                          <NameCell
                            title={asString(work.title)}
                            year={work.year}
                            meta={IP_KIND_LABEL[asString(work.kind)] ?? asString(work.kind)}
                          />
                        </div>
                        <span className="grow">{rolesText(work.roles)}</span>
                      </div>
                    ))
                  )
                ) : null}
              </div>
            </div>
            <div className="dsec" data-testid="library.sec-actions" hidden={!showActions}>
              <h4>操作</h4>
              <div className="chips">
                {drawerMode === 'file' && drawerFile !== null && filePlayKind(drawerFile) !== null ? (
                  <Button
                    size="small"
                    autoInsertSpace={false}
                    data-testid="library.drawer-play"
                    onClick={() => startPlay(drawerFile, asString(drawerIp?.id))}
                  >
                    播放
                  </Button>
                ) : null}
                <Button
                  size="small"
                  autoInsertSpace={false}
                  data-testid="library.drawer-open"
                  disabled={
                    drawerMode === 'file'
                      ? asString(drawerFile?.path) === ''
                      : drawerMode === 'ip'
                        ? ipMaterials.every((m) => asString(m.path) === '')
                        : true
                  }
                  onClick={handleDrawerOpen}
                >
                  打开所在目录
                </Button>
                <Button
                  size="small"
                  autoInsertSpace={false}
                  danger
                  data-testid="library.drawer-remove"
                  hidden={drawerMode !== 'file'}
                  onClick={() => void handleDrawerRemove()}
                >
                  从库中移除
                </Button>
              </div>
              <p className="hintline">从库中移除只删索引，不删磁盘文件。</p>
            </div>
          </div>
        </Drawer>

        {playing !== null ? <PlayModal key={playing.path} media={playing} onClose={() => setPlaying(null)} /> : null}

        <Modal
          open={modal !== null}
          title={modal?.title}
          onCancel={cancelModal}
          keyboard={false}
          maskClosable={false}
          footer={
            modal === null ? null : (
              <>
                {modal.kind !== 'alert' ? (
                  <Button size="small" autoInsertSpace={false} onClick={cancelModal}>
                    取消
                  </Button>
                ) : null}
                <Button
                  size="small"
                  autoInsertSpace={false}
                  type={modal.kind === 'confirm' && modal.danger ? 'default' : 'primary'}
                  danger={modal.kind === 'confirm' && modal.danger}
                  autoFocus={modal.kind !== 'credit'}
                  onClick={submitModal}
                >
                  {modal.okText}
                </Button>
              </>
            )
          }
        >
          {modal === null ? null : modal.kind === 'credit' ? (
            <>
              <div className="field">
                <label htmlFor="library-credit-role">身份</label>
                <Select
                  id="library-credit-role"
                  value={modal.role}
                  options={CREDIT_ROLE_OPTIONS}
                  style={{ width: '100%' }}
                  onChange={(value: string) => setModal({ ...modal, role: value })}
                />
              </div>
              <div className="field">
                <label htmlFor="library-credit-name">姓名</label>
                <Input
                  id="library-credit-name"
                  value={modal.name}
                  placeholder="演员 / 导演 / 角色名"
                  onChange={(event) => setModal({ ...modal, name: event.target.value, error: '' })}
                />
              </div>
              {modal.error !== '' ? <Alert type="error" showIcon message={modal.error} /> : null}
            </>
          ) : (
            <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{modal.message}</p>
          )}
        </Modal>
      </div>
    </div>
  )
}
