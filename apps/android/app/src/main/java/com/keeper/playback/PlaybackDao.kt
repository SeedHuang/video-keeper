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

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: PlaybackMetaEntity)

    @Query("SELECT value FROM playback_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?
}
