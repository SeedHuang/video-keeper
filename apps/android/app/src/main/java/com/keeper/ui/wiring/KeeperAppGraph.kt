package com.keeper.ui.wiring

import android.content.Context
import android.net.Uri
import androidx.room.Room
import com.keeper.library.LibraryService
import com.keeper.library.PlayableDecision
import com.keeper.library.SearchService
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.playback.PlaybackDatabase
import com.keeper.playback.PlaybackRecordService
import com.keeper.player.PlayerController
import com.keeper.sync.db.KeeperDatabase
import java.io.File

/** 页面层唯一装配点：数据库、服务、唯一播放器都在这里建，页面只拿实例。 */
class KeeperAppGraph(context: Context) {
    private val appContext = context.applicationContext
    val filesRoot: File = appContext.getExternalFilesDir(null) ?: appContext.filesDir
    val libraryDb: KeeperLibraryDatabase = KeeperLibraryDatabase.create(appContext)
    val playbackDb: PlaybackDatabase = PlaybackDatabase.create(appContext)
    val library: LibraryService = LibraryService(libraryDb, files = { path -> File(filesRoot, path).exists() })
    val playback: PlaybackRecordService = PlaybackRecordService(
        playbackDb,
        isTerminalIp = { ipId -> libraryDb.libraryDao().getIp(ipId)?.contentType != null },
    )
    val search: SearchService = SearchService(libraryDb, playable = { ipId -> library.playableDecision(ipId) is PlayableDecision.Playable })
    val player: PlayerController = PlayerController.create(
        context = appContext,
        playableDecision = { library.playableDecision(it) },
        resumePosition = { playback.getResume(it) },
    )
    val syncDb: KeeperDatabase = Room.databaseBuilder(appContext, KeeperDatabase::class.java, "keeper-sync.db")
        .addMigrations(KeeperDatabase.MIGRATION_1_2)
        .build()

    fun mediaUri(relativePath: String): String = Uri.fromFile(File(filesRoot, relativePath)).toString()

    suspend fun hasSyncTask(): Boolean = syncDb.syncDao().latestTask() != null

    suspend fun pendingCount(): Int = syncDb.syncDao().allPending().size

    fun close() {
        player.release()
    }
}
