package com.keeper.ui.sync

import android.content.Context
import android.os.StatFs
import androidx.room.Room
import com.keeper.auth.AndroidSessionStore
import com.keeper.auth.ConnectionPrefs
import com.keeper.library.ImportService
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.net.RemoteClient
import com.keeper.sync.ApiResult
import com.keeper.sync.PendingChoice
import com.keeper.sync.PendingItem
import com.keeper.sync.PendingKind
import com.keeper.sync.RemoteSyncApi
import com.keeper.sync.SyncEngine
import com.keeper.sync.db.KeeperDatabase
import com.keeper.sync.db.SyncExcludeEntity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** 同步中心控制器：调度真实同步引擎并只暴露可渲染状态与一次性提示。 */
object SyncRuntime {
    val running = MutableStateFlow(false)
    val paused = MutableStateFlow(false)
}

class SyncCenterController(context: Context) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val client = RemoteClient()
    private val store = AndroidSessionStore(appContext)
    private val prefs = ConnectionPrefs(appContext)
    private val filesRoot = appContext.getExternalFilesDir(null) ?: appContext.filesDir
    private val syncDb = Room.databaseBuilder(appContext, KeeperDatabase::class.java, "keeper-sync.db")
        .addMigrations(KeeperDatabase.MIGRATION_1_2)
        .build()
    private val libraryDb = KeeperLibraryDatabase.create(appContext)
    private val engine = SyncEngine(
        filesRoot = filesRoot,
        syncDao = syncDb.syncDao(),
        libraryDb = libraryDb,
        importService = ImportService(libraryDb),
    )
    private val _state = MutableStateFlow(SyncUiState())
    val state: StateFlow<SyncUiState> = _state
    private val _storage = MutableStateFlow(StorageData())
    val storage: StateFlow<StorageData> = _storage
    private val _notice = MutableStateFlow<String?>(null)
    val notice: StateFlow<String?> = _notice

    private var job: Job? = null
    private var pauseRequested = false
    private var cancelRequested = false
    private var serverUrl: String = prefs.serverUrl

    init {
        connect()
        loadStorage()
    }

    fun clearNotice() {
        _notice.value = null
    }

    fun connect() {
        serverUrl = prefs.serverUrl
        _state.value = _state.value.copy(connecting = true, serverUrl = serverUrl, error = null)
        scope.launch {
            val token = store.token
            val initial = withContext(Dispatchers.IO) { engine.loadInitialState(serverUrl, connected = false) }
            _state.value = initial.copy(serverUrl = serverUrl, connecting = true, loggedIn = !token.isNullOrBlank())
            if (token.isNullOrBlank()) {
                _state.value = _state.value.copy(connecting = false, loggedIn = false, error = "尚未登录，请先在登录页登录手机端")
                return@launch
            }
            val api = RemoteSyncApi(client, serverUrl, token)
            when (val health = withContext(Dispatchers.IO) { api.health() }) {
                is ApiResult.Ok -> {
                    val preview = withContext(Dispatchers.IO) { engine.preview(api) }
                    _state.value = _state.value.copy(
                        connected = true,
                        connecting = false,
                        loggedIn = true,
                        serverUrl = serverUrl,
                        error = null,
                        previewCount = preview?.count ?: 0,
                        previewAdded = preview?.added ?: 0,
                        previewUpdated = preview?.updated ?: 0,
                        previewBytes = preview?.totalBytes ?: 0L,
                    )
                }
                is ApiResult.HttpError -> {
                    _state.value = _state.value.copy(
                        connected = false,
                        connecting = false,
                        error = "电脑端返回异常：${health.message}",
                    )
                }
                is ApiResult.NetworkError -> {
                    _state.value = _state.value.copy(
                        connected = false,
                        connecting = false,
                        error = "连接电脑失败：${health.message}",
                    )
                }
            }
        }
    }

    fun startSync() {
        if (job?.isActive == true) return
        val token = store.token
        if (token.isNullOrBlank()) {
            _state.value = _state.value.copy(loggedIn = false, error = "尚未登录，请先在登录页登录手机端")
            return
        }
        val api = RemoteSyncApi(client, serverUrl, token)
        pauseRequested = false
        cancelRequested = false
        SyncRuntime.running.value = true
        SyncRuntime.paused.value = false
        job = scope.launch {
            val result = withContext(Dispatchers.IO) {
                engine.run(
                    api = api,
                    serverUrl = serverUrl,
                    shouldPause = { pauseRequested },
                    emit = { state -> _state.value = state },
                    shouldCancel = { cancelRequested },
                )
            }
            SyncRuntime.running.value = false
            SyncRuntime.paused.value = result.state == "paused"
            val sessionExpired = result.error?.contains("会话已失效") == true
            val offline = result.error?.contains("连接电脑失败") == true
            _state.value = result.copy(
                connected = if (offline) false else result.connected,
                loggedIn = !sessionExpired,
                serverUrl = serverUrl,
                previewCount = if (result.state == "done" || result.state == "canceled") 0 else _state.value.previewCount,
                previewAdded = if (result.state == "done" || result.state == "canceled") 0 else _state.value.previewAdded,
                previewUpdated = if (result.state == "done" || result.state == "canceled") 0 else _state.value.previewUpdated,
                previewBytes = if (result.state == "done" || result.state == "canceled") 0L else _state.value.previewBytes,
            )
            if (result.state == "done") {
                loadStorage()
                _notice.value = if (result.failCount == 0) "同步完成" else "同步完成，${result.failCount} 项失败"
            }
        }
    }

    fun pause() {
        if (job?.isActive == true) pauseRequested = true
    }

    fun cancel() {
        if (job?.isActive == true) {
            cancelRequested = true
            pauseRequested = true
        }
    }

    fun continueSync() {
        startSync()
    }

    fun retryFailed() {
        startSync()
    }

    fun clearFailureRecords() {
        _state.value = _state.value.copy(failures = emptyList(), failCount = 0)
        _notice.value = "已清除失败记录"
    }

    fun resolvePending(item: PendingItem, choice: PendingChoice) {
        scope.launch {
            val error = resolveOne(item, choice)
            refreshDerived(error)
            _notice.value = error ?: when (choice) {
                PendingChoice.DELETE_COPY -> "已删除 1 项"
                PendingChoice.KEEP_COPY, PendingChoice.KEEP_NO_UPLOAD -> "已保留 1 项"
                PendingChoice.SEND_BACK, PendingChoice.REUPLOAD -> "已重新上传"
            }
            if (choice == PendingChoice.DELETE_COPY) loadStorage()
        }
    }

    fun resolvePendingBatch(items: List<PendingItem>, choice: PendingChoice) {
        if (items.isEmpty()) return
        scope.launch {
            var lastError: String? = null
            for (item in items) {
                val error = resolveOne(item, choice)
                if (error != null) lastError = error
            }
            refreshDerived(lastError)
            _notice.value = lastError ?: when (choice) {
                PendingChoice.DELETE_COPY -> "已删除 ${items.size} 项"
                PendingChoice.KEEP_COPY, PendingChoice.KEEP_NO_UPLOAD -> "已保留 ${items.size} 项"
                PendingChoice.SEND_BACK, PendingChoice.REUPLOAD -> "已重新上传 ${items.size} 项"
            }
            if (choice == PendingChoice.DELETE_COPY) loadStorage()
        }
    }

    private suspend fun resolveOne(item: PendingItem, choice: PendingChoice): String? {
        val token = store.token ?: return "尚未登录，请先登录"
        val api = RemoteSyncApi(client, serverUrl, token)
        return withContext(Dispatchers.IO) { engine.resolvePending(api, item, choice) }
    }

    fun restoreExcluded(paths: List<String>) {
        if (paths.isEmpty()) return
        scope.launch {
            val token = store.token
            if (token.isNullOrBlank()) {
                _notice.value = "尚未登录，请先登录"
                return@launch
            }
            val api = RemoteSyncApi(client, serverUrl, token)
            var lastError: String? = null
            for (path in paths) {
                val error = withContext(Dispatchers.IO) { engine.restoreExcluded(api, path) }
                if (error != null) lastError = error
            }
            refreshDerived(lastError)
            _notice.value = lastError ?: "已恢复 ${paths.size} 项，下次同步将重新拉取"
        }
    }

    /** 存储管理删除：删本机副本 → 写排除记录 → 清素材可用标记 → 通知电脑端 */
    fun deleteLocal(entries: List<Pair<String, Long>>) {
        if (entries.isEmpty()) return
        scope.launch {
            val token = store.token
            val api = token?.takeIf { it.isNotBlank() }?.let { RemoteSyncApi(client, serverUrl, it) }
            val error = withContext(Dispatchers.IO) { engine.deleteLocalFiles(api, entries) }
            refreshDerived(error)
            loadStorage()
            _notice.value = error ?: "已删除 ${entries.size} 项，释放 ${formatBytes(entries.sumOf { it.second })}"
        }
    }

    private suspend fun refreshDerived(error: String? = null) {
        val pending = withContext(Dispatchers.IO) { engine.loadPending() }
        val excluded = withContext(Dispatchers.IO) { engine.loadExcluded() }
        val items = withContext(Dispatchers.IO) { engine.loadExcludedItems() }
        _state.value = _state.value.copy(
            pending = pending,
            nonSynced = excluded,
            excluded = items,
            error = error,
        )
    }

    fun loadStorage() {
        scope.launch {
            val data = withContext(Dispatchers.IO) {
                val rows = libraryDb.libraryDao().storageFiles()
                var video = 0L
                var audio = 0L
                var subtitle = 0L
                for (row in rows) {
                    when (classifyMaterial(row)) {
                        StorageCategory.VIDEO -> video += row.sizeBytes
                        StorageCategory.AUDIO -> audio += row.sizeBytes
                        StorageCategory.SUBTITLE -> subtitle += row.sizeBytes
                        StorageCategory.ALL -> Unit
                    }
                }
                val stat = runCatching { StatFs(filesRoot.absolutePath) }.getOrNull()
                val total = stat?.totalBytes ?: 0L
                val available = stat?.availableBytes ?: 0L
                StorageData(
                    files = rows,
                    totalCapacityBytes = total,
                    availableBytes = available,
                    materialBytes = video + audio + subtitle,
                    videoBytes = video,
                    audioBytes = audio,
                    subtitleBytes = subtitle,
                )
            }
            _storage.value = data
        }
    }

    fun close() {
        scope.coroutineContext[Job]?.cancel()
    }
}
