package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Fts4
import androidx.room.PrimaryKey

/**
 * 搜索全文索引：五列与 `servcies/android/library/index.md:165` 一致。
 * 入库前 `zh_name` 按单字空格切分、`pinyin` 按音节空格切分、`initials` 与 `foreign_name` 原样。
 */
@Entity(tableName = "ip_fts")
@Fts4
data class IpFtsEntity(
    @PrimaryKey(autoGenerate = true) @ColumnInfo(name = "rowid") val rowId: Long = 0,
    @ColumnInfo(name = "ip_id") val ipId: String,
    @ColumnInfo(name = "zh_name") val zhName: String,
    @ColumnInfo(name = "foreign_name") val foreignName: String?,
    @ColumnInfo(name = "pinyin") val pinyin: String,
    @ColumnInfo(name = "initials") val initials: String,
)
