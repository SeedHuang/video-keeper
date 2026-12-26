package com.keeper.sync.db

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.migration.Migration
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Upsert

/** 六表与 `servcies/android/sync/index.md:279-346` 一一对应；表名不带前缀之外的改名 */

@Entity(tableName = "sync_task")
data class SyncTaskEntity(
    @PrimaryKey val id: String,
    val phase: String,
    val state: String,
    val direction: String,
    val totalBytes: Long,
    val doneBytes: Long,
    val pauseReason: String?,
    val startedAt: Long,
    val updatedAt: Long,
)

@Entity(tableName = "sync_baseline")
data class SyncBaselineEntity(
    @PrimaryKey val path: String,
    val hash: String,
    val sizeBytes: Long,
    val mtime: Long,
    val syncedAt: Long,
)

@Entity(tableName = "sync_resume")
data class SyncResumeEntity(
    @PrimaryKey val path: String,
    val offset: Long,
    val updatedAt: Long,
)

@Entity(tableName = "sync_exclude")
data class SyncExcludeEntity(
    @PrimaryKey val path: String,
    val excluded: Boolean,
    val updatedAt: Long,
    val scope: String,
    val sizeBytes: Long = 0,
    val deletedAt: Long = 0,
    val source: String = "phone",
)

@Entity(tableName = "sync_pending")
data class SyncPendingEntity(
    @PrimaryKey val path: String,
    val kind: String,
    val detectedAt: Long,
    val pcSizeBytes: Long,
    val choice: String?,
)

@Entity(tableName = "sync_meta")
data class SyncMetaEntity(
    @PrimaryKey val key: String,
    val value: String,
)

@Dao
interface SyncDao {
    @Query("SELECT * FROM sync_task ORDER BY updatedAt DESC LIMIT 1")
    suspend fun latestTask(): SyncTaskEntity?

    @Upsert
    suspend fun upsertTask(task: SyncTaskEntity)

    @Query("SELECT * FROM sync_baseline WHERE path = :path")
    suspend fun baselineOf(path: String): SyncBaselineEntity?

    @Query("SELECT * FROM sync_baseline")
    suspend fun allBaselines(): List<SyncBaselineEntity>

    @Upsert
    suspend fun upsertBaseline(row: SyncBaselineEntity)

    @Query("DELETE FROM sync_baseline WHERE path = :path")
    suspend fun removeBaseline(path: String)

    @Query("SELECT * FROM sync_resume WHERE path = :path")
    suspend fun resumeOf(path: String): SyncResumeEntity?

    @Upsert
    suspend fun upsertResume(row: SyncResumeEntity)

    @Query("DELETE FROM sync_resume WHERE path = :path")
    suspend fun clearResume(path: String)

    @Query("SELECT * FROM sync_exclude ORDER BY path")
    suspend fun allExcludes(): List<SyncExcludeEntity>

    @Upsert
    suspend fun upsertExclude(row: SyncExcludeEntity)

    @Query("DELETE FROM sync_exclude WHERE path = :path")
    suspend fun deleteExclude(path: String)

    @Query("SELECT * FROM sync_pending ORDER BY detectedAt DESC")
    suspend fun allPending(): List<SyncPendingEntity>

    @Query("SELECT * FROM sync_pending WHERE path = :path")
    suspend fun pendingOf(path: String): SyncPendingEntity?

    @Upsert
    suspend fun upsertPending(row: SyncPendingEntity)

    @Query("DELETE FROM sync_pending WHERE path = :path")
    suspend fun clearPending(path: String)

    @Query("SELECT value FROM sync_meta WHERE key = :key")
    suspend fun meta(key: String): String?

    @Upsert
    suspend fun putMeta(row: SyncMetaEntity)
}

@Database(
    entities = [
        SyncTaskEntity::class,
        SyncBaselineEntity::class,
        SyncResumeEntity::class,
        SyncExcludeEntity::class,
        SyncPendingEntity::class,
        SyncMetaEntity::class,
    ],
    version = 2,
    exportSchema = false,
)
abstract class KeeperDatabase : RoomDatabase() {
    abstract fun syncDao(): SyncDao

    companion object {
        /** 版本 2：排除记录补大小 / 删除时间 / 来源，供非同步列表展示 */
        val MIGRATION_1_2 = object : androidx.room.migration.Migration(1, 2) {
            override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE sync_exclude ADD COLUMN sizeBytes INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE sync_exclude ADD COLUMN deletedAt INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE sync_exclude ADD COLUMN source TEXT NOT NULL DEFAULT 'phone'")
            }
        }
    }
}
