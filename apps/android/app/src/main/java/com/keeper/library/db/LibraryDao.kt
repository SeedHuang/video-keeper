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

    /** 聚合页 / 选集：按 `ord` 升序取子项 */
    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind, n.num AS num, e.ord AS ord
        FROM ip_edge e JOIN ip_node n ON n.id = e.child_id
        WHERE e.parent_id = :parentId AND e.relation = :relation
        ORDER BY e.ord ASC
        """,
    )
    suspend fun childRows(parentId: String, relation: String): List<ChildRow>

    /** 详情页只给已同步物料（可播三条的第二层过滤，文件存在性仍由探针判） */
    @Query(
        """
        SELECT m.id AS id, m.kind AS kind, m.path AS path, m.lang AS lang, m.name AS name
        FROM material_binding b JOIN material m ON m.id = b.material_id
        WHERE b.ip_id = :ipId AND m.sync_state = 'synced'
        ORDER BY b.ord ASC
        """,
    )
    suspend fun syncedMaterials(ipId: String): List<MaterialRow>

    /** 集所属的季（无季剧返回 null，由虚拟第 1 季承接） */
    @Query("SELECT parent_id FROM ip_edge WHERE child_id = :childId AND relation = 'season_episode' LIMIT 1")
    suspend fun seasonOfEpisode(childId: String): String?

    /** 没有季节点的剧（虚拟第 1 季候选）：剧下至少有一集可播 */
    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind, n.num AS num
        FROM ip_node n
        WHERE n.kind = 'tvseries'
          AND NOT EXISTS (SELECT 1 FROM ip_edge e WHERE e.parent_id = n.id AND e.relation = 'series_season')
          AND EXISTS (
            SELECT 1 FROM ip_edge e2
            JOIN material_binding b ON b.ip_id = e2.child_id
            JOIN material m ON m.id = b.material_id
            WHERE e2.parent_id = n.id AND e2.relation = 'season_episode' AND m.sync_state = 'synced'
          )
        ORDER BY n.created_at DESC
        """,
    )
    suspend fun virtualSeasonCandidates(): List<BrowseRow>

    /** 演员 / 角色行：`cast_pair` 回表 `ip_node` */
    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind, n.num AS num
        FROM cast_pair c JOIN ip_node n ON n.id = c.actor_id
        WHERE c.ip_id = :ipId
        """,
    )
    suspend fun creditsRows(ipId: String): List<BrowseRow>

    @Query("SELECT value FROM library_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: LibraryMetaEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertIp(node: IpNodeEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMaterials(rows: List<MaterialEntity>)
}
