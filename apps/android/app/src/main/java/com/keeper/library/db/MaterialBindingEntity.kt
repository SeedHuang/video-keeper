package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** 物料到 IP 的单向绑定：一条物料只绑一个 IP，role 区分主物料 / 音轨 / 字幕 / 歌词 */
@Entity(
    tableName = "material_binding",
    indices = [Index(value = ["ip_id", "role"], name = "idx_binding_ip")],
)
data class MaterialBindingEntity(
    @PrimaryKey @ColumnInfo(name = "material_id") val materialId: String,
    @ColumnInfo(name = "ip_id") val ipId: String,
    val role: String,
    @ColumnInfo(defaultValue = "0") val ord: Int,
)
