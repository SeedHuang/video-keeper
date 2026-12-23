package com.keeper.player

import android.os.Bundle
import androidx.media3.common.Player
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/** 通知与媒体会话用的一条曲目信息：只有曲名与封面，不存库字段 */
data class PlaybackTrack(val ipId: String, val title: String, val poster: String?)

data class NotificationAction(val key: String, val title: String)

data class NotificationSpec(
    val channelId: String,
    val title: String,
    val actions: List<NotificationAction>,
)

/** 通知内容与动作：暂停 / 继续 / 下一首三件，锁屏与通知栏共用 */
object PlaybackNotification {
    const val CHANNEL_ID = "keeper-playback"
    const val CHANNEL_NAME = "播放控制"
    const val ACTION_PAUSE = "pause"
    const val ACTION_RESUME = "resume"
    const val ACTION_NEXT = "next"

    /** 通知权限被拒时页面要给这句说明，不能静默无声 */
    const val NOTIFICATION_DENIED_HINT = "通知已关闭，锁屏无法控制"

    fun build(track: PlaybackTrack): NotificationSpec = NotificationSpec(
        channelId = CHANNEL_ID,
        title = track.title,
        actions = listOf(
            NotificationAction(ACTION_PAUSE, "暂停"),
            NotificationAction(ACTION_RESUME, "继续"),
            NotificationAction(ACTION_NEXT, "下一首"),
        ),
    )
}

/**
 * 前台服务与通知权限被拒时的降级：权限不足不抛到外层，只返回 false，
 * 让页面去显示 [PlaybackNotification.NOTIFICATION_DENIED_HINT]（V-14 的失败面不能是静默）。
 */
object ForegroundStartGuard {
    fun start(block: () -> Unit): Boolean = try {
        block()
        true
    } catch (_: SecurityException) {
        false
    } catch (_: IllegalStateException) {
        false
    }
}

/**
 * 后台播放：`MediaSessionService` 持会话，退出详情页不停播。
 * 播放内核实例由 `PlaybackSessions` 在 `PlayerController` 建实例时登记，本类不自己 new 播放器。
 */
class PlaybackService : MediaSessionService() {

    private var mediaSession: MediaSession? = null

    override fun onCreate() {
        super.onCreate()
        val player = PlaybackSessions.player ?: return
        mediaSession = MediaSession.Builder(this, player).build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun onTaskRemoved(rootIntent: android.content.Intent?) {
        // 退出详情页 / 划掉任务不停播：只有内核真的空闲才停服务
        val player = PlaybackSessions.player
        if (player == null || !player.isPlaying) stopSelf()
    }

    override fun onDestroy() {
        mediaSession?.release()
        mediaSession = null
        super.onDestroy()
    }
}

/** 进程内唯一的播放内核登记处：`PlaybackService` 与会话绑定用它拿同一个 Player 实例 */
object PlaybackSessions {
    @Volatile
    var player: Player? = null

    fun attach(player: Player) {
        this.player = player
    }

    fun detach(player: Player) {
        if (this.player === player) this.player = null
    }

    /** 会话元数据（曲名）供通知与锁屏读取 */
    fun metadataExtras(track: PlaybackTrack): Bundle = Bundle().apply {
        putString(KEY_IP_ID, track.ipId)
        putString(KEY_TITLE, track.title)
        putString(KEY_POSTER, track.poster)
    }

    const val KEY_IP_ID = "keeper.ipId"
    const val KEY_TITLE = "keeper.title"
    const val KEY_POSTER = "keeper.poster"
}
