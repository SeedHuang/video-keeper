package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity

@Entity(tableName = "tag_dimension", primaryKeys = ["tag_id", "dimension_id"])
data class TagDimensionEntity(
    @ColumnInfo(name = "tag_id") val tagId: String,
    @ColumnInfo(name = "dimension_id") val dimensionId: String,
)
