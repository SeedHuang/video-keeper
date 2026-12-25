package com.keeper.library.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/**
 * 媒体库：11 张业务表 + 1 张全文索引虚拟表。
 * 单写多读：写只经 [ImportDao]（由 ImportService 调），读只经 [LibraryDao] / [SearchDao]。
 * 版本 2：`ip_node` 加 `year / overview / air_date`、`cast_pair` 加 `role / ord`（Q-3 / Q-4 / Q-5）。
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
    version = 2,
    exportSchema = true,
)
abstract class KeeperLibraryDatabase : RoomDatabase() {
    abstract fun libraryDao(): LibraryDao

    abstract fun importDao(): ImportDao

    abstract fun searchDao(): SearchDao

    companion object {
        const val NAME = "keeper-library.db"

        /** 只向前迁移：只加列，不重建表、不破坏性迁移（TC-046） */
        val MIGRATION_1_2: Migration = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE ip_node ADD COLUMN year INTEGER")
                db.execSQL("ALTER TABLE ip_node ADD COLUMN overview TEXT")
                db.execSQL("ALTER TABLE ip_node ADD COLUMN air_date TEXT")
                db.execSQL("ALTER TABLE cast_pair ADD COLUMN role TEXT")
                db.execSQL("ALTER TABLE cast_pair ADD COLUMN ord INTEGER")
            }
        }

        val MIGRATIONS: Array<Migration> = arrayOf(MIGRATION_1_2)

        fun create(context: Context): KeeperLibraryDatabase =
            Room.databaseBuilder(context, KeeperLibraryDatabase::class.java, NAME)
                .addMigrations(*MIGRATIONS)
                .build()
    }
}
