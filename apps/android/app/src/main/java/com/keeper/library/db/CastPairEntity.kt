package com.keeper.library.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** 出演关系：角色与演员成对，AI 作品可只有角色（`servcies/android/library/index.md:90`） */
@Entity(
    tableName = "cast_pair",
    indices = [Index(value = ["ip_id"], name = "idx_cast_ip")],
)
data class CastPairEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "ip_id") val ipId: String,
    @ColumnInfo(name = "character_id") val characterId: String?,
    @ColumnInfo(name = "actor_id") val actorId: String?,
)
