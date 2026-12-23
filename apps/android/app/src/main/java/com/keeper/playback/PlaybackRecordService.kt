package com.keeper.playback

/**
 * 播放记录唯一写入口：95% 置完成、`play_count` 只在本次播放首次跨 95% 时 +1、
 * 播放中 5 秒一次节拍，暂停与退出各强制写一次。进度只认终端 IP。
 */
class PlaybackRecordService(
    private val db: PlaybackDatabase,
    private val isTerminalIp: suspend (String) -> Boolean = { true },
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val dao get() = db.playbackDao()
    private var lastWriteAt = 0L
    private val countedSessions = mutableSetOf<String>()

    suspend fun recordProgress(
        ipId: String,
        positionMs: Long,
        durationMs: Long,
        sessionId: String = "",
        force: Boolean = false,
    ): Boolean {
        if (!isTerminalIp(ipId)) return false
        val now = clock()
        if (!force) {
            if (lastWriteAt == 0L) {
                lastWriteAt = now
                return false
            }
            if (now - lastWriteAt < WRITE_INTERVAL_MS) return false
        }
        lastWriteAt = now

        val previous = dao.get(ipId)
        val finished = when {
            durationMs <= 0L -> previous?.finished ?: 0
            positionMs * 100 >= durationMs * 95 -> 1
            else -> previous?.finished ?: 0
        }
        val crossed = durationMs > 0L && positionMs * 100 >= durationMs * 95
        val counted = if (crossed && countedSessions.add(sessionId)) 1 else 0
        dao.upsert(
            PlaybackRecordEntity(
                ipId = ipId,
                positionMs = positionMs,
                durationMs = durationMs,
                finished = finished,
                playCount = (previous?.playCount ?: 0) + counted,
                dirty = 1,
                uploadedAt = previous?.uploadedAt,
                updatedAt = now,
                deviceId = previous?.deviceId,
                origin = previous?.origin ?: "local",
            ),
        )
        return true
    }

    suspend fun onPause(ipId: String, positionMs: Long, durationMs: Long, sessionId: String = "") =
        recordProgress(ipId, positionMs, durationMs, sessionId, force = true)

    suspend fun onExit(ipId: String, positionMs: Long, durationMs: Long, sessionId: String = "") =
        recordProgress(ipId, positionMs, durationMs, sessionId, force = true)

    /** 无记录返回 0（不返回 -1 / null / 秒） */
    suspend fun getResume(ipId: String): Long = dao.get(ipId)?.positionMs ?: 0L

    suspend fun listRecent(limit: Int = 200): List<PlaybackRecordEntity> = dao.listRecent(limit)

    suspend fun deleteRecord(ipId: String) = dao.delete(ipId)

    suspend fun clearAll() = dao.clear()

    companion object {
        const val WRITE_INTERVAL_MS = 5_000L
        const val FINISHED_RATIO_PERCENT = 95L
    }
}
