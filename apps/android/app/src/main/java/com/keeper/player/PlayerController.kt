package com.keeper.player

import android.content.Context
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.keeper.library.PlayableDecision

/** 不可播的两种原因：文案逐字不同，命中任一种都不构造播放器（V-15） */
enum class BlockReason(val message: String) {
    NOT_SYNCED("未同步，去 PC 端同步"),
    FILE_MISSING("文件缺失，去 PC 端重新同步"),
}

sealed interface OpenResult {
    data object Playing : OpenResult
    data class Blocked(val reason: BlockReason) : OpenResult
}

sealed interface PlayerUiState {
    data object Idle : PlayerUiState
    data object Preparing : PlayerUiState
    data class Ready(val speed: Float) : PlayerUiState
    data class Blocked(val reason: BlockReason) : PlayerUiState
    data class Failed(val message: String) : PlayerUiState
}

/**
 * 播放内核最小面（Media3 `Player` 的子集）：真机由 [Media3Engine] 实现，
 * 单测注入 fake 驱动，保证「是否构造播放器 / 是否 seek」都能在 JVM 上判。
 */
interface PlayerEngine {
    interface Listener {
        fun onReady()
        fun onEnded()
        fun onError(message: String)
    }

    val currentPositionMs: Long
    val durationMs: Long

    fun setMedia(uri: String, title: String? = null)
    fun prepare()
    fun play()
    fun pause()
    fun seekTo(positionMs: Long)
    fun setSpeed(speed: Float)

    /** 切音轨只改 `TrackSelectionParameters`：不重设 MediaItem、不重建播放器 */
    fun selectAudioTrack(trackId: String)
    fun release()
    fun addListener(listener: Listener)
    fun isPlaying(): Boolean = false
}

/**
 * 全应用唯一播放器：一个 `ExoPlayer` 实例，视频与音频只换 `MediaItem`，
 * 控制入口只有本类。断点续播等 `STATE_READY` 之后才 `seekTo`（早调会被忽略）。
 */
class PlayerController(
    private val playableDecision: suspend (String) -> PlayableDecision,
    private val resumePosition: suspend (String) -> Long = { 0L },
    private val engineFactory: () -> PlayerEngine,
) {
    private var engine: PlayerEngine? = null
    private var pendingResumeMs = 0L
    private var currentIpId: String? = null
    private var createdCount = 0

    var state: PlayerUiState = PlayerUiState.Idle
        private set
    var speed: Float = NORMAL_SPEED
        private set
    var currentMediaUri: String? = null
        private set
    var selectedAudioTrackId: String? = null
        private set
    var selectedSubtitleId: String? = null
        private set

    /** 构造过几个播放器实例：视频与音频共用时永远是 1（TC-B3-01 的判据） */
    val engineCreations: Int get() = createdCount

    val positionMs: Long get() = engine?.currentPositionMs ?: 0L
    val durationMs: Long get() = engine?.durationMs ?: 0L
    val isPlaying: Boolean get() = engine?.isPlaying() ?: false

    private var videoSurface: android.view.SurfaceView? = null

    /** 视频页把 SurfaceView 交给唯一控制器；音频页传 null 清空画面输出 */
    fun attachVideoSurface(view: android.view.SurfaceView?) {
        if (videoSurface === view) return
        videoSurface = view
        (engine as? Media3Engine)?.attachSurface(view)
    }

    fun seekTo(positionMs: Long) {
        val target = clampPosition(positionMs, durationMs)
        engine?.seekTo(target)
    }

    private val listener = object : PlayerEngine.Listener {
        override fun onReady() {
            val player = engine ?: return
            val target = pendingResumeMs
            pendingResumeMs = 0L
            if (target > 0L) {
                player.seekTo(clampPosition(target, player.durationMs))
            }
            player.setSpeed(speed)
            state = PlayerUiState.Ready(speed)
        }

        override fun onEnded() {
            state = PlayerUiState.Ready(speed)
        }

        override fun onError(message: String) {
            releaseEngine()
            state = PlayerUiState.Failed(message)
        }
    }

    suspend fun open(ipId: String, uri: String, title: String? = null): OpenResult {
        val blockReason = when (playableDecision(ipId)) {
            PlayableDecision.Playable -> null
            PlayableDecision.FileMissing -> BlockReason.FILE_MISSING
            PlayableDecision.NotSynced, PlayableDecision.NoMaterial -> BlockReason.NOT_SYNCED
        }
        if (blockReason != null) {
            state = PlayerUiState.Blocked(blockReason)
            return OpenResult.Blocked(blockReason)
        }

        val player = engine ?: engineFactory().also {
            Log.d(TAG, "createPlayer")
            createdCount++
            it.addListener(listener)
            engine = it
            (it as? Media3Engine)?.attachSurface(videoSurface)
        }
        currentIpId = ipId
        currentMediaUri = uri
        pendingResumeMs = resumePosition(ipId)
        state = PlayerUiState.Preparing
        player.setMedia(uri, title)
        player.prepare()
        player.play()
        return OpenResult.Playing
    }

    /** 出错后重试：先释放旧实例，再按同一个 IP 重开 */
    suspend fun retry(): OpenResult? {
        val ipId = currentIpId ?: return null
        val uri = currentMediaUri ?: return null
        releaseEngine()
        return open(ipId, uri)
    }

    fun pause() = engine?.pause()

    fun resume() = engine?.play()

    /** 音轨切换：不重设 MediaItem、不重建播放器，只换轨 */
    fun selectAudioTrack(trackId: String) {
        selectedAudioTrackId = trackId
        engine?.selectAudioTrack(trackId)
    }

    /** 字幕选择只改叠加层文本来源，与播放内核无关 */
    fun selectSubtitle(subtitleId: String?) {
        selectedSubtitleId = subtitleId
    }

    /** 倍速只有离散档位由上层给，这里只夹到 [0.5, 2.0] 并透传内核 */
    fun setSpeed(speed: Float): Float {
        val applied = speed.coerceIn(MIN_SPEED, MAX_SPEED)
        this.speed = applied
        engine?.setSpeed(applied)
        if (state is PlayerUiState.Ready) state = PlayerUiState.Ready(applied)
        return applied
    }

    /** 退出页面时调：释放实例，倍速回 1.0× */
    fun release() {
        releaseEngine()
        speed = NORMAL_SPEED
        currentIpId = null
        currentMediaUri = null
        state = PlayerUiState.Idle
    }

    private fun releaseEngine() {
        engine?.release()
        engine = null
    }

    private fun clampPosition(positionMs: Long, durationMs: Long): Long =
        if (durationMs <= 0L) positionMs.coerceAtLeast(0L) else positionMs.coerceIn(0L, durationMs)

    companion object {
        const val TAG = "KeeperPlayer"
        const val NORMAL_SPEED = 1.0f
        const val MIN_SPEED = 0.5f
        const val MAX_SPEED = 2.0f

        /** 真机装配：内核固定走 Media3，页面只拿这个已装好的控制器 */
        fun create(
            context: Context,
            playableDecision: suspend (String) -> PlayableDecision,
            resumePosition: suspend (String) -> Long,
        ): PlayerController =
            PlayerController(playableDecision, resumePosition) { Media3Engine(context) }
    }
}

/** 真机内核：全应用唯一的 ExoPlayer 构造点，只有这里 new 播放器 */
internal class Media3Engine(context: Context) : PlayerEngine {
    private val player: ExoPlayer = ExoPlayer.Builder(context).build()
    private var listener: PlayerEngine.Listener? = null
    private var surface: android.view.SurfaceView? = null

    fun attachSurface(view: android.view.SurfaceView?) {
        if (surface === view) return
        surface?.let { player.clearVideoSurfaceView(it) }
        surface = view
        view?.let { player.setVideoSurfaceView(it) }
    }

    init {
        PlaybackSessions.attach(player)
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                when (playbackState) {
                    Player.STATE_READY -> listener?.onReady()
                    Player.STATE_ENDED -> listener?.onEnded()
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                listener?.onError(error.message ?: error.errorCodeName)
            }
        })
    }

    override val currentPositionMs: Long get() = player.currentPosition
    override val durationMs: Long get() = player.duration.coerceAtLeast(0L)
    override fun isPlaying(): Boolean = player.isPlaying

    override fun setMedia(uri: String, title: String?) {
        val item = MediaItem.Builder()
            .setUri(uri)
            .setMediaMetadata(
                androidx.media3.common.MediaMetadata.Builder()
                    .setTitle(title)
                    .build(),
            )
            .build()
        player.setMediaItem(item)
    }

    override fun prepare() = player.prepare()

    override fun play() = player.play()

    override fun pause() = player.pause()

    override fun seekTo(positionMs: Long) = player.seekTo(positionMs)

    override fun setSpeed(speed: Float) {
        player.setPlaybackSpeed(speed)
    }

    override fun selectAudioTrack(trackId: String) {
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguage(trackId)
            .build()
    }

    override fun release() {
        surface?.let { player.clearVideoSurfaceView(it) }
        surface = null
        PlaybackSessions.detach(player)
        player.release()
    }

    override fun addListener(listener: PlayerEngine.Listener) {
        this.listener = listener
    }
}
