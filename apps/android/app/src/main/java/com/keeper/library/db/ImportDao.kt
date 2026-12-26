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
    suspend fun insertCastPairs(rows: List<CastPairEntity>)

    @Query("SELECT COUNT(*) FROM cast_pair")
    suspend fun countCastPairs(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMaterials(rows: List<MaterialEntity>)

    @Query("UPDATE material SET sync_state = :state, updated_at = :now WHERE path = :path")
    suspend fun setMaterialSyncStateByPath(path: String, state: String, now: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertBindings(rows: List<MaterialBindingEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertFts(rows: List<IpFtsEntity>)

    @Query("DELETE FROM ip_fts WHERE ip_id IN (:ipIds)")
    suspend fun deleteFtsByIps(ipIds: List<String>)

    @Query("DELETE FROM ip_fts")
    suspend fun clearFts()

    @Query("SELECT * FROM ip_node")
    suspend fun selectAllNodes(): List<IpNodeEntity>

    @Query("SELECT COUNT(*) FROM ip_node")
    suspend fun countNodes(): Int

    @Query("SELECT COUNT(*) FROM ip_fts")
    suspend fun countFts(): Int

    @Query("SELECT COUNT(*) FROM ip_edge")
    suspend fun countEdges(): Int

    @Query("SELECT COUNT(*) FROM material")
    suspend fun countMaterials(): Int

    @Query("SELECT COUNT(*) FROM material_binding")
    suspend fun countBindings(): Int

    @Query("SELECT MAX(updated_at) FROM ip_node")
    suspend fun maxNodeUpdatedAt(): Long?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: LibraryMetaEntity)

    @Query("SELECT value FROM library_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?
}
