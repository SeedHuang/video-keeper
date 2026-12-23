package com.keeper.playback

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** 每个终端 IP 一条：同一 IP 反复播放只更新，不追加历史（`servcies/android/playback/index.md:55`） */
@Entity(
    tableName = "playback_record",
    indices = [
        Index(value = ["updated_at"], name = "idx_record_updated", orders = [Index.Order.DESC]),
        Index(value = ["dirty", "updated_at"], name = "idx_record_dirty"),
    ],
)
data class PlaybackRecordEntity(
    @PrimaryKey @ColumnInfo(name = "ip_id") val ipId: String,
    @ColumnInfo(name = "position_ms", defaultValue = "0") val positionMs: Long,
    @ColumnInfo(name = "duration_ms", defaultValue = "0") val durationMs: Long,
    @ColumnInfo(defaultValue = "0") val finished: Int,
    @ColumnInfo(name = "play_count", defaultValue = "0") val playCount: Int,
    @ColumnInfo(defaultValue = "0") val dirty: Int,
    @ColumnInfo(name = "uploaded_at") val uploadedAt: Long?,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "device_id") val deviceId: String?,
    @ColumnInfo(defaultValue = "'local'") val origin: String,
)
