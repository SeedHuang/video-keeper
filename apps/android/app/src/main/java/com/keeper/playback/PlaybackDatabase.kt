package com.keeper.playback

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

/** 播放记录库：两表，不存标题 / 封面 / 集号，不建到媒体库的跨库外键 */
@Database(
    entities = [PlaybackRecordEntity::class, PlaybackMetaEntity::class],
    version = 1,
    exportSchema = true,
)
abstract class PlaybackDatabase : RoomDatabase() {
    abstract fun playbackDao(): PlaybackDao

    companion object {
        const val NAME = "keeper-playback.db"

        fun create(context: Context): PlaybackDatabase =
            Room.databaseBuilder(context, PlaybackDatabase::class.java, NAME).build()
    }
}
