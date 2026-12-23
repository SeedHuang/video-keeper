package com.keeper.playback

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/** 播放库元信息：只允许 `schemaVersion` 与 `lastCleanupAt` 两个键 */
@Entity(tableName = "playback_meta")
data class PlaybackMetaEntity(
    @PrimaryKey val key: String,
    @ColumnInfo(name = "value") val value: String,
) {
    companion object {
        const val SCHEMA_VERSION = "schemaVersion"
        const val LAST_CLEANUP_AT = "lastCleanupAt"
    }
}
