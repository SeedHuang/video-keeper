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

    /** 可播三条里的物料面：只回路径与同步状态，文件存在性由服务层探针判 */
    @Query(
        """
        SELECT m.path AS path, m.sync_state AS sync_state
        FROM material_binding b JOIN material m ON m.id = b.material_id
        WHERE b.ip_id = :ipId
        """,
    )
    suspend fun playableRows(ipId: String): List<PlayableRow>

    /** 浏览分页：`scopeKind` / `scopeType` / `collectionType` 三选一，其余传 null 表示不限 */
    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind, n.num AS num
        FROM ip_node n
        WHERE (:scopeKind IS NULL OR n.kind = :scopeKind)
          AND (:scopeType IS NULL OR n.content_type = :scopeType)
          AND (:collectionType IS NULL OR EXISTS (
            SELECT 1 FROM ip_edge e JOIN ip_node c ON c.id = e.child_id
            WHERE e.parent_id = n.id AND e.relation = 'album_item' AND c.content_type = :collectionType
          ))
          AND EXISTS (
            SELECT 1 FROM material_binding b JOIN material m ON m.id = b.material_id
            WHERE b.ip_id = n.id AND m.sync_state = 'synced'
          )
        ORDER BY CASE WHEN :sort = 'name' THEN n.zh_name END ASC, n.created_at DESC
        LIMIT :limit OFFSET :offset
        """,
    )
    suspend fun browseRows(
        scopeKind: String?,
        scopeType: String?,
        collectionType: String?,
        sort: String,
        limit: Int,
        offset: Int,
    ): List<BrowseRow>

    @Query(
        """
        SELECT COUNT(DISTINCT n.id)
        FROM ip_node n
        WHERE (:scopeKind IS NULL OR n.kind = :scopeKind)
          AND (:scopeType IS NULL OR n.content_type = :scopeType)
          AND (:collectionType IS NULL OR EXISTS (
            SELECT 1 FROM ip_edge e JOIN ip_node c ON c.id = e.child_id
            WHERE e.parent_id = n.id AND e.relation = 'album_item' AND c.content_type = :collectionType
          ))
          AND EXISTS (
            SELECT 1 FROM material_binding b JOIN material m ON m.id = b.material_id
            WHERE b.ip_id = n.id AND m.sync_state = 'synced'
          )
        """,
    )
    suspend fun countBrowse(scopeKind: String?, scopeType: String?, collectionType: String?): Int

    @Query("SELECT value FROM library_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: LibraryMetaEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertIp(node: IpNodeEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMaterials(rows: List<MaterialEntity>)
}
