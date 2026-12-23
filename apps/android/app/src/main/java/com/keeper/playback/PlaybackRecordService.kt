package com.keeper.playback

/** 同步侧的一条远端进度：只带合并需要的字段，不带封面标题等展示字段 */
data class RemoteProgress(
    val ipId: String,
    val positionMs: Long,
    val updatedAt: Long,
    val playCount: Int = 0,
    val durationMs: Long = 0,
    val finished: Int = 0,
)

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

    /** 取走待上传批次：上限夹到 200，取走**不清** `dirty`（回执才清） */
    suspend fun exportPending(limit: Int = EXPORT_BATCH_LIMIT): List<PlaybackRecordEntity> =
        dao.exportPending(limit.coerceIn(0, EXPORT_BATCH_LIMIT))

    /** 上传成功回执：清 `dirty` 与写 `uploaded_at` 两个动作一起做 */
    suspend fun ackPending(ids: List<String>, uploadedAt: Long = clock()): Int {
        if (ids.isEmpty()) return 0
        return dao.ackPending(ids, uploadedAt)
    }

    /**
     * 远端进度合并（晚者胜、同时间取本地、计数取大）；远端来的记录不回流出境，
     * 因此覆盖后 `dirty = 0`、`origin = 'remote'`。单批最多 200 条。
     */
    suspend fun applyRemote(entries: List<RemoteProgress>): Int {
        var applied = 0
        for (entry in entries.take(EXPORT_BATCH_LIMIT)) {
            val local = dao.get(entry.ipId)
            if (local != null && local.updatedAt >= entry.updatedAt) continue
            dao.upsert(
                PlaybackRecordEntity(
                    ipId = entry.ipId,
                    positionMs = entry.positionMs,
                    durationMs = if (entry.durationMs > 0L) entry.durationMs else local?.durationMs ?: 0L,
                    finished = maxOf(entry.finished, local?.finished ?: 0),
                    playCount = maxOf(entry.playCount, local?.playCount ?: 0),
                    dirty = 0,
                    uploadedAt = local?.uploadedAt ?: entry.updatedAt,
                    updatedAt = entry.updatedAt,
                    deviceId = local?.deviceId,
                    origin = "remote",
                ),
            )
            applied++
        }
        return applied
    }

    companion object {
        const val WRITE_INTERVAL_MS = 5_000L
        const val FINISHED_RATIO_PERCENT = 95L
        const val EXPORT_BATCH_LIMIT = 200
    }
}
