package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/** 库元信息：schema 版本、分片版本、上次导入时间、Tab 角标已读时间 */
@Entity(tableName = "library_meta")
data class LibraryMetaEntity(
    @PrimaryKey val key: String,
    @ColumnInfo(name = "value") val value: String,
)
