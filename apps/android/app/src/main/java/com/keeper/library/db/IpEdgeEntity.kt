package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index

/** 层级与引用边：父子与引用共用一张边表，relation 决定语义（`servcies/android/library/index.md:77`） */
@Entity(
    tableName = "ip_edge",
    primaryKeys = ["parent_id", "child_id", "relation"],
    indices = [Index(value = ["child_id", "relation"], name = "idx_edge_child")],
)
data class IpEdgeEntity(
    @ColumnInfo(name = "parent_id") val parentId: String,
    @ColumnInfo(name = "child_id") val childId: String,
    val relation: String,
    @ColumnInfo(defaultValue = "0") val ord: Int,
)
