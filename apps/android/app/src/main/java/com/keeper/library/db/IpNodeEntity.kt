package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** 内容节点：可播终端 IP 与季 / 专辑等分组共用一张表，用 kind 区分（`servcies/android/library/index.md:63`） */
@Entity(
    tableName = "ip_node",
    indices = [
        Index(value = ["kind"], name = "idx_ip_kind"),
        Index(value = ["content_type"], name = "idx_ip_content_type"),
        Index(value = ["created_at"], name = "idx_ip_created", orders = [Index.Order.DESC]),
    ],
)
data class IpNodeEntity(
    @PrimaryKey val id: String,
    val kind: String,
    @ColumnInfo(name = "content_type") val contentType: String?,
    @ColumnInfo(name = "zh_name") val zhName: String,
    @ColumnInfo(name = "foreign_name") val foreignName: String?,
    val poster: String?,
    val num: Int?,
    @ColumnInfo(name = "is_character", defaultValue = "0") val isCharacter: Int,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    /** 年份（TC-042 / Q-3）；旧库升级后为 NULL */
    val year: Int? = null,
    /** 简介，缺省 NULL 不编造（TC-042 / Q-3） */
    val overview: String? = null,
    /** 播出日期 YYYY-MM-DD，仅 episode（TC-042 / Q-5） */
    @ColumnInfo(name = "air_date") val airDate: String? = null,
)
