package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "tag")
data class TagEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "zh_name") val zhName: String,
    @ColumnInfo(name = "foreign_name") val foreignName: String?,
)
