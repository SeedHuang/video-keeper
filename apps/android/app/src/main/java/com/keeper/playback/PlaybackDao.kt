package com.keeper.playback

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Upsert

@Dao
interface PlaybackDao {
    @Upsert
    suspend fun upsert(record: PlaybackRecordEntity)

    @Query("SELECT * FROM playback_record WHERE ip_id = :ipId")
    suspend fun get(ipId: String): PlaybackRecordEntity?

    @Query("DELETE FROM playback_record WHERE ip_id = :ipId")
    suspend fun delete(ipId: String)

    @Query("DELETE FROM playback_record")
    suspend fun clear()

    @Query("SELECT * FROM playback_record ORDER BY updated_at DESC LIMIT :limit")
    suspend fun listRecent(limit: Int): List<PlaybackRecordEntity>

    @Query("SELECT COUNT(*) FROM playback_record")
    suspend fun count(): Int

    /** 待上传批次：只取 `dirty = 1`，按 `updated_at` 稳定分批；取走不清标志 */
    @Query("SELECT * FROM playback_record WHERE dirty = 1 ORDER BY updated_at ASC LIMIT :limit")
    suspend fun exportPending(limit: Int): List<PlaybackRecordEntity>

    @Query("UPDATE playback_record SET dirty = 0, uploaded_at = :uploadedAt WHERE ip_id IN (:ids)")
    suspend fun ackPending(ids: List<String>, uploadedAt: Long): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: PlaybackMetaEntity)

    @Query("SELECT value FROM playback_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?
}
