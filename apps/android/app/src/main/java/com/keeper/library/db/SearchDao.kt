package com.keeper.library.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

/** 搜索侧 DAO：MATCH 串一律参数化传入（`servcies/android/library/index.md:236`） */
@Dao
interface SearchDao {
    @Query("SELECT ip_id FROM ip_fts WHERE ip_fts MATCH :matchQuery")
    suspend fun matchIpIds(matchQuery: String): List<String>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(rows: List<IpFtsEntity>)

    @Query("DELETE FROM ip_fts WHERE ip_id = :ipId")
    suspend fun deleteByIp(ipId: String)

    @Query("SELECT COUNT(*) FROM ip_fts")
    suspend fun count(): Int
}
