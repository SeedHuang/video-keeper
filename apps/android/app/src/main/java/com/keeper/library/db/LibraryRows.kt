package com.keeper.library.db

import androidx.room.ColumnInfo

/** 浏览查询的扁平行：标题、封面与季号直接来自 `ip_node` */
data class BrowseRow(
    val id: String,
    val title: String,
    val poster: String?,
    val kind: String,
    val num: Int?,
)

/** 可播判定用的物料行：只取路径与同步状态 */
data class PlayableRow(
    @ColumnInfo(name = "path") val path: String,
    @ColumnInfo(name = "sync_state") val syncState: String,
)

/** 子项行：带 `ord`，聚合页与选集按它升序 */
data class ChildRow(
    val id: String,
    val title: String,
    val poster: String?,
    val kind: String,
    val num: Int?,
    val ord: Int,
)

/** 详情页物料行：只取已同步的 */
data class MaterialRow(
    val id: String,
    val kind: String,
    val path: String,
    val lang: String?,
    val name: String,
)

/** 搜索候选行：相关性在服务层按四档计算 */
data class SearchRow(
    val id: String,
    val title: String,
    val poster: String?,
    val kind: String,
    val contentType: String?,
    val createdAt: Long,
)

/** 终端 IP 的所属组：季 / 专辑；无父组时返回 null（单体记录） */
data class GroupRow(
    val parentId: String,
    val kind: String,
)

/** 出演关系行：角色 / 演员回表 ip_node，带 role / ord（TC-048） */
data class CastRow(
    val characterName: String?,
    val actorName: String?,
    val role: String?,
    val ord: Int?,
)

/** 存储管理：已同步物料 × 绑定 IP（按大小降序由服务层排序）；只列 synced 物料 */
data class StorageFileRow(
    val id: String,
    val name: String,
    val kind: String,
    val format: String,
    val sizeBytes: Long,
    val durationMs: Long?,
    val path: String,
    val lang: String?,
    val createdAt: Long,
    val ipId: String,
    val ipTitle: String,
    val ipKind: String,
    val contentType: String?,
    val foreignName: String?,
    val role: String,
)
