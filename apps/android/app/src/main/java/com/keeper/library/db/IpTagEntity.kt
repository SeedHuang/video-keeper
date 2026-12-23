package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity

@Entity(tableName = "ip_tag", primaryKeys = ["ip_id", "tag_id"])
data class IpTagEntity(
    @ColumnInfo(name = "ip_id") val ipId: String,
    @ColumnInfo(name = "tag_id") val tagId: String,
)
