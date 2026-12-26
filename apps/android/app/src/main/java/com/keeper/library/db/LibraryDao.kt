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
          AND (
            EXISTS (
              SELECT 1 FROM material_binding b JOIN material m ON m.id = b.material_id
              WHERE b.ip_id = n.id AND m.sync_state = 'synced'
            )
            OR (
              n.kind = 'season' AND EXISTS (
                SELECT 1 FROM ip_edge e
                JOIN material_binding b ON b.ip_id = e.child_id
                JOIN material m ON m.id = b.material_id
                WHERE e.parent_id = n.id AND e.relation = 'season_episode' AND m.sync_state = 'synced'
              )
            )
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
          AND (
            EXISTS (
              SELECT 1 FROM material_binding b JOIN material m ON m.id = b.material_id
              WHERE b.ip_id = n.id AND m.sync_state = 'synced'
            )
            OR (
              n.kind = 'season' AND EXISTS (
                SELECT 1 FROM ip_edge e
                JOIN material_binding b ON b.ip_id = e.child_id
                JOIN material m ON m.id = b.material_id
                WHERE e.parent_id = n.id AND e.relation = 'season_episode' AND m.sync_state = 'synced'
              )
            )
          )
        """,
    )
    suspend fun countBrowse(scopeKind: String?, scopeType: String?, collectionType: String?): Int

    /** Tab 角标：上次查看之后新增的条数（口径与 `countBrowse` 一致，外加 `created_at` 下界） */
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
          AND n.created_at > :since
          AND EXISTS (
            SELECT 1 FROM material_binding b JOIN material m ON m.id = b.material_id
            WHERE b.ip_id = n.id AND m.sync_state = 'synced'
          )
        """,
    )
    suspend fun countNewSince(
        scopeKind: String?,
        scopeType: String?,
        collectionType: String?,
        since: Long,
    ): Int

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

    /** 演员 / 角色行：`cast_pair` 回表 `ip_node` */
    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind, n.num AS num
        FROM cast_pair c JOIN ip_node n ON n.id = c.actor_id
        WHERE c.ip_id = :ipId
        """,
    )
    suspend fun creditsRows(ipId: String): List<BrowseRow>

    /** 出演关系带角色 / 演员 / role / ord（TC-048） */
    @Query(
        """
        SELECT p.zh_name AS characterName, a.zh_name AS actorName, c.role AS role, c.ord AS ord
        FROM cast_pair c
        LEFT JOIN ip_node p ON p.id = c.character_id
        LEFT JOIN ip_node a ON a.id = c.actor_id
        WHERE c.ip_id = :ipId
        ORDER BY COALESCE(c.ord, 0), c.id
        """,
    )
    suspend fun castRows(ipId: String): List<CastRow>

    /** 导演名：`ip_edge.ip_director` 回表 person（TC-048 / TC-050） */
    @Query(
        """
        SELECT n.zh_name FROM ip_edge e JOIN ip_node n ON n.id = e.child_id
        WHERE e.parent_id = :ipId AND e.relation = 'ip_director'
        ORDER BY e.ord, n.zh_name
        """,
    )
    suspend fun directorNames(ipId: String): List<String>

    /** 季所属的剧（季人物回退取剧集级，TC-050） */
    @Query("SELECT parent_id FROM ip_edge WHERE child_id = :seasonId AND relation = 'series_season' LIMIT 1")
    suspend fun seriesOfSeason(seasonId: String): String?

    /** 终端 IP 的所属组（季 / 专辑），无父组返回空 */
    @Query(
        """
        SELECT e.parent_id AS parentId, n.kind AS kind
        FROM ip_edge e JOIN ip_node n ON n.id = e.parent_id
        WHERE e.child_id = :ipId AND e.relation IN ('season_episode','album_item')
        LIMIT 1
        """,
    )
    suspend fun groupOf(ipId: String): GroupRow?

    @Query("SELECT COUNT(*) FROM ip_edge WHERE parent_id = :parentId AND relation = 'album_item'")
    suspend fun albumItemCount(parentId: String): Int

    /** 搜索候选三源：标题 LIKE / FTS 命中 id / 人物或标签回表 */
    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind,
               n.content_type AS contentType, n.created_at AS createdAt
        FROM ip_node n
        WHERE n.zh_name LIKE '%' || :word || '%' AND $SCOPE_FILTER
        """,
    )
    suspend fun likeCandidates(scopeClass: String?, scopeType: String?, word: String): List<SearchRow>

    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind,
               n.content_type AS contentType, n.created_at AS createdAt
        FROM ip_node n
        WHERE n.id IN (:ids) AND $SCOPE_FILTER
        """,
    )
    suspend fun idCandidates(scopeClass: String?, scopeType: String?, ids: List<String>): List<SearchRow>

    @Query(
        """
        SELECT n.id AS id, n.zh_name AS title, n.poster AS poster, n.kind AS kind,
               n.content_type AS contentType, n.created_at AS createdAt
        FROM ip_node n
        WHERE $SCOPE_FILTER AND (
          EXISTS (SELECT 1 FROM cast_pair c JOIN ip_node p ON p.id = c.actor_id
                  WHERE c.ip_id = n.id AND p.zh_name LIKE '%' || :word || '%')
          OR EXISTS (SELECT 1 FROM ip_tag t JOIN tag g ON g.id = t.tag_id
                  WHERE t.ip_id = n.id AND g.zh_name LIKE '%' || :word || '%')
        )
        """,
    )
    suspend fun otherFieldCandidates(scopeClass: String?, scopeType: String?, word: String): List<SearchRow>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putHistory(row: SearchHistoryEntity)

    @Query("SELECT word FROM search_history WHERE scope = :scope ORDER BY at DESC LIMIT 10")
    suspend fun history(scope: String): List<String>

    @Query(
        """
        DELETE FROM search_history WHERE scope = :scope AND word NOT IN (
          SELECT word FROM search_history WHERE scope = :scope ORDER BY at DESC LIMIT 10
        )
        """,
    )
    suspend fun trimHistory(scope: String)

    @Query("DELETE FROM search_history WHERE word = :word AND scope = :scope")
    suspend fun removeHistory(word: String, scope: String)

    @Query("DELETE FROM search_history WHERE scope = :scope")
    suspend fun clearHistory(scope: String)

    companion object {
        /** scope 硬边界：`video` / `sound` 按大类，单类型按 `content_type`，都不传则不限 */
        const val SCOPE_FILTER = "(:scopeType IS NULL OR n.content_type = :scopeType) " +
            "AND (n.content_type IS NOT NULL OR n.kind IN ('season','album','tvseries')) AND " +
            "(:scopeClass IS NULL OR (:scopeClass = 'video' AND n.content_type IN ('movie','episode','shortVideo')) " +
            "OR (:scopeClass = 'sound' AND n.content_type IN ('music','audiobook')))"
    }

    /** 存储管理文件列表：只列已同步（synced）物料，按占用大小降序，同大小按名称升序 */
    @Query(
        """
        SELECT m.id AS id, m.name AS name, m.kind AS kind, m.format AS format,
               m.size_bytes AS sizeBytes, m.duration_ms AS durationMs, m.path AS path,
               m.lang AS lang, m.created_at AS createdAt, b.ip_id AS ipId, b.role AS role,
               n.zh_name AS ipTitle, n.kind AS ipKind, n.content_type AS contentType,
               n.foreign_name AS foreignName
        FROM material_binding b
        JOIN material m ON m.id = b.material_id
        JOIN ip_node n ON n.id = b.ip_id
        WHERE m.sync_state = 'synced'
        ORDER BY m.size_bytes DESC, m.name ASC
        """,
    )
    suspend fun storageFiles(): List<StorageFileRow>

    @Query("SELECT value FROM library_meta WHERE key = :key")
    suspend fun getMeta(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(meta: LibraryMetaEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertIp(node: IpNodeEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMaterials(rows: List<MaterialEntity>)
}
