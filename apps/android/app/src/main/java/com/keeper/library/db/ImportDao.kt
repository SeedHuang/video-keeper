package com.keeper.library.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

/** 写侧唯一入口的 DAO：只由 [com.keeper.library.ImportService] 调用 */
@Dao
interface ImportDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertNodes(rows: List<IpNodeEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertEdges(rows: List<IpEdgeEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMaterials(rows: List<MaterialEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertBindings(rows: List<MaterialBindingEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertFts(rows: List<IpFtsEntity>)

    @Query("DELETE FROM ip_fts WHERE ip_id = :ipId")
    suspend fun deleteFtsByIp(ipId: String)

    @Query("SELECT COUNT(*) FROM ip_node")
    suspend fun countNodes(): Int

    @Query("SELECT COUNT(*) FROM ip_fts")
    suspend fun countFts(): Int
}
