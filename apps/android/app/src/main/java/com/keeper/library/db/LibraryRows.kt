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
