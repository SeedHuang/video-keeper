package com.keeper.sync

import com.keeper.playback.PlaybackRecordEntity
import com.keeper.playback.PlaybackRecordService
import com.keeper.playback.RemoteProgress

/**
 * 同步内核与播放记录的唯一交界：只调服务接口（取批次 / 回执 / 合并），
 * 不持 DAO、不直写表（plan Global Constraints 与 S-32）。
 */
class ProgressSyncAdapter(private val playback: PlaybackRecordService) {

    suspend fun takeBatch(limit: Int = PlaybackRecordService.EXPORT_BATCH_LIMIT): List<PlaybackRecordEntity> =
        playback.exportPending(limit)

    suspend fun confirmUploaded(ids: List<String>) {
        playback.ackPending(ids)
    }

    suspend fun mergeRemote(entries: List<RemoteProgress>) {
        playback.applyRemote(entries)
    }
}
