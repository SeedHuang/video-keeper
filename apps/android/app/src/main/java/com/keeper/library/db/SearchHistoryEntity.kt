package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index

/** 本地搜索历史：不上传、不参与同步 */
@Entity(
    tableName = "search_history",
    primaryKeys = ["word", "scope"],
    indices = [Index(value = ["scope", "at"], name = "idx_history_scope", orders = [Index.Order.ASC, Index.Order.DESC])],
)
data class SearchHistoryEntity(
    val word: String,
    val scope: String,
    val at: Long,
)
