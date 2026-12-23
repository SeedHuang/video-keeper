package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** 物料（文件）：video / audio / subtitle 共用；`sync_state` 由同步服务写，查询侧只认 `synced` */
@Entity(
    tableName = "material",
    indices = [
        Index(value = ["path"], unique = true),
        Index(value = ["kind", "sync_state"], name = "idx_material_kind"),
    ],
)
data class MaterialEntity(
    @PrimaryKey val id: String,
    val kind: String,
    val format: String,
    val name: String,
    val path: String,
    @ColumnInfo(name = "size_bytes") val sizeBytes: Long,
    @ColumnInfo(name = "duration_ms") val durationMs: Long?,
    val hash: String,
    val lang: String?,
    @ColumnInfo(name = "is_director", defaultValue = "0") val isDirector: Int,
    @ColumnInfo(name = "sync_state", defaultValue = "'pending'") val syncState: String,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)
