package com.keeper.library.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

/** 读侧查询收口：页面与 ViewModel 不直接引 DAO（plan Global Constraints） */
@Dao
interface LibraryDao {
    @Query("SELECT * FROM ip_node WHERE id = :id")
    suspend fun getIp(id: String): IpNodeEntity?

    @Query("SELECT COUNT(*) FROM ip_node WHERE kind = :kind")
    suspend fun countByKind(kind: String): Int

    /** 中文检索走主表 LIKE：FTS4 默认分词丢弃 CJK 字符，中文 token 不入索引 */
    @Query("SELECT id FROM ip_node WHERE zh_name LIKE '%' || :word || '%' ORDER BY created_at DESC")
    suspend fun searchByZhName(word: String): List<String>

    @Query("SELECT id FROM material WHERE sync_state = 'synced' ORDER BY id")
    suspend fun listPlayableMaterialIds(): List<String>

    @Query("SELECT * FROM material WHERE id = :id")
    suspend fun getMaterial(id: String): MaterialEntity?

    @Query("SELECT * FROM material_binding WHERE ip_id = :ipId ORDER BY ord")
    suspend fun listBindings(ipId: String): List<MaterialBindingEntity>

    @Query("SELECT value FROM library_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: LibraryMetaEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertIp(node: IpNodeEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMaterials(rows: List<MaterialEntity>)
}
