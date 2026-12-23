package com.keeper.library.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

/**
 * 媒体库：11 张业务表 + 1 张全文索引虚拟表。
 * 单写多读：写只经 [ImportDao]（由 ImportService 调），读只经 [LibraryDao] / [SearchDao]。
 */
@Database(
    entities = [
        IpNodeEntity::class,
        IpEdgeEntity::class,
        CastPairEntity::class,
        TagEntity::class,
        DimensionEntity::class,
        TagDimensionEntity::class,
        IpTagEntity::class,
        MaterialEntity::class,
        MaterialBindingEntity::class,
        SearchHistoryEntity::class,
        LibraryMetaEntity::class,
        IpFtsEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
abstract class KeeperLibraryDatabase : RoomDatabase() {
    abstract fun libraryDao(): LibraryDao

    abstract fun importDao(): ImportDao

    abstract fun searchDao(): SearchDao

    companion object {
        const val NAME = "keeper-library.db"

        fun create(context: Context): KeeperLibraryDatabase =
            Room.databaseBuilder(context, KeeperLibraryDatabase::class.java, NAME).build()
    }
}
