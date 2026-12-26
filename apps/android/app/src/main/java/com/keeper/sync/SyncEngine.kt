package com.keeper.sync

import com.keeper.library.FragmentType
import com.keeper.library.ImportResult
import com.keeper.library.ImportService
import com.keeper.library.db.ImportDao
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.sync.db.KeeperDatabase
import com.keeper.sync.db.SyncBaselineEntity
import com.keeper.sync.db.SyncDao
import com.keeper.sync.db.SyncExcludeEntity
import com.keeper.sync.db.SyncMetaEntity
import com.keeper.sync.db.SyncPendingEntity
import com.keeper.sync.db.SyncResumeEntity
import com.keeper.sync.db.SyncTaskEntity
import com.keeper.ui.sync.SyncUiState
import com.keeper.ui.sync.autoResolvedPaths
import org.json.JSONObject
import java.io.File

/** 空闲预览：当前清单与本地基线的差异（用于「有 N 项待同步」） */
data class DiffPreview(val count: Int, val added: Int, val updated: Int, val totalBytes: Long)

/**
 * P4 同步引擎：把 PC 清单/资料库分片/媒体文件真实同步到手机，上行新增媒体与待确认回传，
 * 并驱动同步中心状态。阶段顺序、断点、排除与待确认复用 [SyncCore] 纯逻辑；本类负责 Room、文件与网络接线。
 */
class SyncEngine(
    private val filesRoot: File,
    private val syncDao: SyncDao,
    private val libraryDb: KeeperLibraryDatabase,
    private val importService: ImportService,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val importDao: ImportDao get() = libraryDb.importDao()

    private data class PlannedFile(val item: RemoteFile, val offset: Long)

    suspend fun loadPending(): List<PendingItem> =
        syncDao.allPending().mapNotNull { row ->
            val kind = runCatching { PendingKind.valueOf(row.kind) }.getOrNull() ?: return@mapNotNull null
            PendingItem(row.path, kind, row.pcSizeBytes, row.detectedAt)
        }

    suspend fun loadExcluded(): List<String> = syncDao.allExcludes().filter { it.excluded }.map { it.path }

    suspend fun loadExcludedItems(): List<ExcludedItem> =
        syncDao.allExcludes().filter { it.excluded }.map { row ->
            ExcludedItem(
                path = row.path,
                sizeBytes = row.sizeBytes,
                deletedAt = if (row.deletedAt > 0) row.deletedAt else row.updatedAt,
                source = row.source.ifBlank { row.scope },
            )
        }

    suspend fun loadInitialState(serverUrl: String, connected: Boolean): SyncUiState {
        val task = syncDao.latestTask()
        val staleRunning = task?.state == "running" || task?.state == "connecting"
        val state = when {
            staleRunning -> "paused"
            task != null -> task.state
            else -> "idle"
        }
        val lastSyncAt = syncDao.meta("lastSyncAt")?.toLongOrNull()
        return SyncUiState(
            connected = connected,
            phase = when {
                staleRunning -> "上次同步被中断"
                task?.state == "paused" -> "已暂停"
                task?.state == "done" -> "上次同步完成"
                task?.state == "failed" -> "上次同步失败"
                task?.state == "canceled" -> "已取消"
                else -> "未开始"
            },
            state = state,
            totalBytes = task?.totalBytes ?: 0L,
            doneBytes = task?.doneBytes ?: 0L,
            pauseReason = if (staleRunning) "上次同步被中断，点击继续从断点续传" else task?.pauseReason,
            pending = loadPending(),
            nonSynced = loadExcluded(),
            excluded = loadExcludedItems(),
            lastSyncedAt = lastSyncAt,
            serverUrl = serverUrl,
        )
    }

    /** 只比对清单，不传输：空闲时展示待同步项与字节数 */
    suspend fun preview(api: RemoteSyncApi): DiffPreview? {
        val manifest = when (val res = api.fetchManifest()) {
            is ApiResult.Ok -> res.value
            else -> return null
        }
        val excludedSet = loadExcluded().toSet()
        val pendingSet = loadPending().map { it.path }.toSet()
        var added = 0
        var updated = 0
        var bytes = 0L
        for (item in manifest.items) {
            if (item.path in excludedSet || item.path in pendingSet) continue
            val target = localFile(item.path)
            val remoteMeta = FileMeta(item.path, item.size, item.mtime, "${item.size}:${item.mtime}")
            val localMeta = if (target.exists()) FileMeta(item.path, target.length(), target.lastModified()) else null
            val decision = decideDiff(localMeta, remoteMeta, pending = false, localHash = null)
            when (decision) {
                Decision.EXCLUDED -> Unit
                Decision.SKIP -> Unit
                Decision.SEND, Decision.NEED_HASH -> {
                    if (target.exists() && target.length() == item.size) updated += 1 else added += 1
                    bytes += item.size
                }
            }
        }
        return DiffPreview(added + updated, added, updated, bytes)
    }

    suspend fun run(
        api: RemoteSyncApi,
        serverUrl: String,
        shouldPause: () -> Boolean,
        emit: (SyncUiState) -> Unit,
        shouldCancel: () -> Boolean = { false },
    ): SyncUiState {
        val now0 = clock()
        var state = SyncUiState(connected = true, phase = "准备同步", state = "running", serverUrl = serverUrl, loggedIn = true)
        val failures = mutableListOf<String>()
        var added = 0
        var updated = 0
        var skipped = 0
        var totalBytes = 0L
        var doneBytes = 0L
        var currentFile: String? = null
        var totalFiles = 0
        var doneFiles = 0
        var currentPending = loadPending()
        var currentExcluded = loadExcluded()
        var currentExcludedItems = loadExcludedItems()
        var currentLastSync = syncDao.meta("lastSyncAt")?.toLongOrNull()

        var lastSampleAt = now0
        var lastSampleBytes = 0L
        var speedBps = 0L

        fun sampleSpeed(done: Long) {
            val now = clock()
            val dt = now - lastSampleAt
            if (dt >= 500) {
                val delta = done - lastSampleBytes
                if (delta >= 0) {
                    val inst = delta * 1000L / dt
                    speedBps = if (speedBps <= 0) inst else (speedBps * 2 + inst) / 3
                }
                lastSampleAt = now
                lastSampleBytes = done
            }
        }

        fun remainingMs(): Long {
            if (speedBps <= 0 || totalBytes <= 0) return -1
            val left = (totalBytes - doneBytes).coerceAtLeast(0)
            return left * 1000L / speedBps
        }

        fun resetSpeed() {
            lastSampleAt = clock()
            lastSampleBytes = doneBytes
            speedBps = 0
        }

        suspend fun reloadDerived() {
            currentPending = loadPending()
            currentExcluded = loadExcluded()
            currentExcludedItems = loadExcludedItems()
        }

        suspend fun persist(phase: String, taskState: String, pauseReason: String? = null) {
            syncDao.upsertTask(
                SyncTaskEntity(
                    id = "singleton",
                    phase = phase,
                    state = taskState,
                    direction = "down",
                    totalBytes = totalBytes,
                    doneBytes = doneBytes,
                    pauseReason = pauseReason,
                    startedAt = now0,
                    updatedAt = clock(),
                ),
            )
        }

        fun publish(
            phase: String,
            taskState: String,
            pauseReason: String? = null,
            error: String? = null,
            summary: SyncSummary? = null,
        ) {
            state = SyncUiState(
                connected = true,
                loggedIn = true,
                phase = phase,
                state = taskState,
                totalBytes = totalBytes,
                doneBytes = doneBytes,
                added = added,
                updated = updated,
                okCount = added + updated,
                skipCount = skipped,
                failCount = failures.size,
                failures = failures.toList(),
                nonSynced = currentExcluded,
                excluded = currentExcludedItems,
                pending = currentPending,
                summary = summary,
                error = error,
                pauseReason = pauseReason,
                currentFile = currentFile,
                totalFiles = totalFiles,
                doneFiles = doneFiles,
                speedBps = if (taskState == "running") speedBps else 0,
                remainingMs = if (taskState == "running") remainingMs() else -1,
                lastSyncedAt = currentLastSync,
                serverUrl = serverUrl,
            )
            emit(state)
        }

        suspend fun pauseAt(phase: String, reason: String): SyncUiState {
            currentFile = null
            persist(phase, "paused", reason)
            publish(phase, "paused", pauseReason = reason)
            return state
        }

        suspend fun canceledAt(phase: String): SyncUiState {
            currentFile = null
            syncDao.upsertTask(
                SyncTaskEntity("singleton", phase, "canceled", "down", totalBytes, doneBytes, null, now0, clock()),
            )
            publish("已取消", "canceled")
            return state
        }

        // 1. PRECHECK：清单 + 基线 + 排除 + 断点 → 判定每项动作
        if (shouldCancel()) return canceledAt("PRECHECK")
        publish("阶段 1/2 · 下行 · 准备", "connecting")
        val manifestRes = api.fetchManifest()
        val manifest = when (manifestRes) {
            is ApiResult.Ok -> manifestRes.value
            is ApiResult.HttpError -> {
                val msg = if (manifestRes.status == 401) "会话已失效，请重新登录" else "获取清单失败：${manifestRes.message}"
                publish("同步失败", "failed", error = msg)
                persist("PRECHECK", "failed", msg)
                return state
            }
            is ApiResult.NetworkError -> {
                val msg = "连接电脑失败：${manifestRes.message}"
                publish("连接失败", "failed", error = msg)
                persist("PRECHECK", "failed", msg)
                return state
            }
        }
        val excludedSet = currentExcluded.toSet()
        val pendingSet = currentPending.map { it.path }.toSet()
        val plan = mutableListOf<PlannedFile>()
        var initialDone = 0L
        for (item in manifest.items) {
            if (item.path in pendingSet) continue
            val target = localFile(item.path)
            val remoteMeta = FileMeta(item.path, item.size, item.mtime, "${item.size}:${item.mtime}")
            val localMeta = if (target.exists()) {
                FileMeta(item.path, target.length(), target.lastModified())
            } else {
                null
            }
            val baseline = syncDao.baselineOf(item.path)
            val decision = decideDiff(
                local = localMeta,
                remote = remoteMeta,
                pending = excludedSet.contains(item.path),
                localHash = baseline?.hash,
            )
            when (decision) {
                Decision.EXCLUDED -> Unit
                Decision.SKIP -> {
                    skipped += 1
                }
                Decision.SEND, Decision.NEED_HASH -> {
                    val part = partFile(item.path)
                    if (part.exists() && part.length() > item.size) part.delete()
                    val offset = if (part.exists()) part.length() else 0L
                    plan += PlannedFile(item, offset)
                    initialDone += offset
                }
            }
        }
        totalFiles = plan.size
        doneFiles = 0
        totalBytes = plan.sumOf { it.item.size }
        doneBytes = initialDone
        resetSpeed()

        // 2. DELETIONS：处理 PC 删除事件与拒收列表 → 待确认
        if (shouldCancel()) return canceledAt("DELETIONS")
        persist("DELETIONS", "running")
        publish("阶段 1/2 · 下行 · 处理删除事件", "running")
        val cursor = syncDao.meta("deletionCursor")?.toLongOrNull() ?: 0L
        when (val del = api.fetchDeletions(cursor)) {
            is ApiResult.Ok -> {
                var newCursor = cursor
                for (event in del.value.items) {
                    newCursor = maxOf(newCursor, event.deletedAt)
                    val target = localFile(event.path)
                    if (target.exists()) {
                        if (syncDao.pendingOf(event.path) == null) {
                            syncDao.upsertPending(
                                SyncPendingEntity(
                                    path = event.path,
                                    kind = PendingKind.PC_DELETED.name,
                                    detectedAt = clock(),
                                    pcSizeBytes = event.sizeBytes,
                                    choice = null,
                                ),
                            )
                        }
                    }
                }
                newCursor = maxOf(newCursor, del.value.cursor)
                syncDao.putMeta(SyncMetaEntity("deletionCursor", newCursor.toString()))
            }
            is ApiResult.HttpError -> failures += "拉取删除事件失败：${del.message}"
            is ApiResult.NetworkError -> failures += "拉取删除事件失败：${del.message}"
        }
        val rejectedPaths = mutableSetOf<String>()
        when (val rejected = api.fetchRejected()) {
            is ApiResult.Ok -> {
                rejectedPaths += rejected.value
                for (path in rejected.value) {
                    if (localFile(path).exists() && syncDao.pendingOf(path) == null) {
                        syncDao.upsertPending(
                            SyncPendingEntity(path, PendingKind.UPLOAD_REJECTED.name, clock(), localFile(path).length(), null),
                        )
                    }
                }
            }
            is ApiResult.HttpError -> failures += "拉取拒收列表失败：${rejected.message}"
            is ApiResult.NetworkError -> failures += "拉取拒收列表失败：${rejected.message}"
        }
        val manifestPaths = manifest.items.map { it.path }.toSet()
        for (path in autoResolvedPaths(currentPending, manifestPaths, rejectedPaths)) {
            syncDao.clearPending(path)
        }
        reloadDerived()

        // 3. DOWN_CONFIG：检查资料库分片版本
        if (shouldCancel()) return canceledAt("DOWN_CONFIG")
        persist("DOWN_CONFIG", "running")
        publish("阶段 1/2 · 下行配置", "running")
        val localLibVersion = syncDao.meta("libraryDataVersion")?.toIntOrNull() ?: -1
        val libraryMeta = when (val metaRes = api.fetchLibraryMeta()) {
            is ApiResult.Ok -> metaRes.value
            is ApiResult.HttpError -> {
                failures += "拉取资料库版本失败：${metaRes.message}"
                null
            }
            is ApiResult.NetworkError -> {
                failures += "拉取资料库版本失败：${metaRes.message}"
                null
            }
        }
        val needShards = libraryMeta != null && libraryMeta.shards.isNotEmpty() &&
            (localLibVersion < 0 || libraryMeta.dataVersion > localLibVersion)

        // 4. DOWN_IPINFO：下载分片并导入资料库
        if (needShards && libraryMeta != null) {
            persist("DOWN_IPINFO", "running")
            publish("阶段 1/2 · 下行资料库分片", "running")
            var allOk = true
            for ((_, fileName) in libraryMeta.shards) {
                if (shouldCancel()) return canceledAt("DOWN_IPINFO")
                if (shouldPause()) return pauseAt("阶段 1/2 · 下行资料库分片", "已暂停，点击继续")
                when (val shardRes = api.fetchShard(fileName)) {
                    is ApiResult.Ok -> {
                        val result = importService.importFragment(
                            type = FragmentType.IP,
                            version = "${libraryMeta.dataVersion}:$fileName",
                            json = shardRes.value,
                            schemaOverride = libraryMeta.schemaVersion,
                        )
                        if (result is ImportResult.Rejected) {
                            allOk = false
                            failures += "资料库分片 $fileName 被拒绝：${result.reason}"
                        }
                    }
                    is ApiResult.HttpError -> {
                        allOk = false
                        failures += "下载资料库分片 $fileName 失败：${shardRes.message}"
                    }
                    is ApiResult.NetworkError -> {
                        allOk = false
                        failures += "下载资料库分片 $fileName 失败：${shardRes.message}"
                    }
                }
            }
            if (allOk) {
                syncDao.putMeta(SyncMetaEntity("libraryDataVersion", libraryMeta.dataVersion.toString()))
                syncDao.putMeta(SyncMetaEntity("libraryUpdatedAt", libraryMeta.updatedAt.toString()))
            }
        }

        // 5. DOWN_MEDIA：逐文件 Range 下载，断点与失败分开处理
        persist("DOWN_MEDIA", "running")
        publish("阶段 1/2 · 下行媒体", "running")
        var extraCompleted = 0L
        for (planned in plan) {
            if (shouldCancel()) return canceledAt("阶段 1/2 · 下行媒体")
            if (shouldPause()) return pauseAt("阶段 1/2 · 下行媒体", "已暂停，点击继续断点续传")
            val item = planned.item
            val target = localFile(item.path)
            val part = partFile(item.path)
            val existedBefore = target.exists() || syncDao.baselineOf(item.path) != null
            val startOffset = if (part.exists()) part.length() else 0L
            currentFile = item.path
            doneFiles = plan.indexOf(planned)
            publish("阶段 1/2 · 下行媒体", "running")
            var lastEmit = 0L
            val outcome = api.downloadMedia(
                path = item.path,
                partFile = part,
                offset = startOffset,
                shouldPause = shouldPause,
                onBytes = { onDisk ->
                    doneBytes = initialDone + extraCompleted - startOffset + onDisk
                    sampleSpeed(doneBytes)
                    val now = System.currentTimeMillis()
                    if (now - lastEmit >= 200) {
                        lastEmit = now
                        publish("阶段 1/2 · 下行媒体", "running")
                    }
                },
                shouldCancel = shouldCancel,
            )
            when (outcome) {
                is DownloadOutcome.Completed -> {
                    target.parentFile?.mkdirs()
                    if (target.exists()) target.delete()
                    if (!part.renameTo(target)) {
                        failures += "${item.path}：保存文件失败"
                        part.delete()
                        continue
                    }
                    target.setLastModified(item.mtime)
                    val syncedAt = clock()
                    syncDao.upsertBaseline(
                        SyncBaselineEntity(item.path, "${item.size}:${item.mtime}", item.size, item.mtime, syncedAt),
                    )
                    syncDao.clearResume(item.path)
                    importDao.setMaterialSyncStateByPath(item.path, "synced", syncedAt)
                    if (existedBefore) updated += 1 else added += 1
                    extraCompleted += item.size - startOffset
                    doneBytes = initialDone + extraCompleted
                    doneFiles = plan.indexOf(planned) + 1
                    publish("阶段 1/2 · 下行媒体", "running")
                }
                is DownloadOutcome.Paused -> {
                    doneBytes = initialDone + extraCompleted - startOffset + outcome.offset
                    syncDao.upsertResume(SyncResumeEntity(item.path, outcome.offset, clock()))
                    persist("DOWN_MEDIA", "paused", outcome.message)
                    publish("阶段 1/2 · 下行媒体", "paused", pauseReason = outcome.message)
                    return state
                }
                is DownloadOutcome.Canceled -> {
                    return canceledAt("阶段 1/2 · 下行媒体")
                }
                is DownloadOutcome.Failed -> {
                    failures += "${item.path}：${outcome.message}"
                    if (outcome.notFound) {
                        syncDao.clearResume(item.path)
                    }
                    publish("阶段 1/2 · 下行媒体", "running")
                }
            }
        }
        currentFile = null
        doneBytes = totalBytes
        doneFiles = plan.size

        // 6. LOCAL_CHECK：按本地文件存在与否刷新素材 sync_state
        if (shouldCancel()) return canceledAt("LOCAL_CHECK")
        persist("LOCAL_CHECK", "running")
        publish("本地校验", "running")
        val nowCheck = clock()
        for (item in manifest.items) {
            val exists = localFile(item.path).exists()
            importDao.setMaterialSyncStateByPath(item.path, if (exists) "synced" else "pending", nowCheck)
        }

        // 7. UP：上行手机新增媒体 → 排除清单 → 播放进度
        persist("UP", "running")
        val pendingNow = loadPending().map { it.path }.toSet()
        val excludedNow = loadExcluded().toSet()
        val uploads = localMediaFiles()
            .filter { file ->
                val rel = relPath(file)
                rel !in manifestPaths && rel !in pendingNow && rel !in excludedNow && file.length() > 0
            }
            .sortedBy { it.absolutePath }
        currentFile = null
        totalFiles = uploads.size
        doneFiles = 0
        totalBytes = uploads.sumOf { it.length() }
        doneBytes = 0L
        extraCompleted = 0L
        resetSpeed()
        publish("阶段 2/2 · 上行", "running")
        for (file in uploads) {
            if (shouldCancel()) return canceledAt("阶段 2/2 · 上行")
            if (shouldPause()) {
                persist("UP", "paused", "已暂停，点击继续断点续传")
                publish("阶段 2/2 · 上行", "paused", pauseReason = "已暂停，点击继续断点续传")
                return state
            }
            val rel = relPath(file)
            currentFile = rel
            publish("阶段 2/2 · 上行", "running")
            var lastEmit = 0L
            val outcome = api.uploadFile(
                path = rel,
                file = file,
                shouldPause = shouldPause,
                shouldCancel = shouldCancel,
                onBytes = { sent ->
                    doneBytes = extraCompleted + sent
                    sampleSpeed(doneBytes)
                    val now = System.currentTimeMillis()
                    if (now - lastEmit >= 200) {
                        lastEmit = now
                        publish("阶段 2/2 · 上行", "running")
                    }
                },
            )
            when (outcome) {
                is UploadOutcome.Completed -> {
                    extraCompleted += file.length()
                    doneBytes = extraCompleted
                    doneFiles += 1
                    added += 1
                    syncDao.clearResume(rel)
                    publish("阶段 2/2 · 上行", "running")
                }
                is UploadOutcome.Paused -> {
                    doneBytes = extraCompleted + outcome.offset
                    syncDao.upsertResume(SyncResumeEntity(rel, outcome.offset, clock()))
                    persist("UP", "paused", outcome.message)
                    publish("阶段 2/2 · 上行", "paused", pauseReason = outcome.message)
                    return state
                }
                is UploadOutcome.Canceled -> return canceledAt("阶段 2/2 · 上行")
                is UploadOutcome.Rejected -> {
                    if (syncDao.pendingOf(rel) == null) {
                        syncDao.upsertPending(
                            SyncPendingEntity(rel, PendingKind.UPLOAD_REJECTED.name, clock(), file.length(), null),
                        )
                    }
                    reloadDerived()
                    publish("阶段 2/2 · 上行", "running")
                }
                is UploadOutcome.Failed -> {
                    failures += "$rel：${outcome.message}"
                    publish("阶段 2/2 · 上行", "running")
                }
            }
        }
        currentFile = null
        doneBytes = totalBytes
        doneFiles = uploads.size

        // 排除清单与进度上报
        if (shouldCancel()) return canceledAt("UP")
        val excludes = syncDao.allExcludes()
        if (excludes.isNotEmpty()) {
            when (val post = api.postExclude(excludes.map { it.path to it.excluded }, clock())) {
                is ApiResult.Ok -> Unit
                is ApiResult.HttpError -> failures += "上行排除清单失败：${post.message}"
                is ApiResult.NetworkError -> failures += "上行排除清单失败：${post.message}"
            }
        }
        when (val progress = api.postProgress(emptyList<JSONObject>())) {
            is ApiResult.Ok -> Unit
            is ApiResult.HttpError -> failures += "上行进度失败：${progress.message}"
            is ApiResult.NetworkError -> failures += "上行进度失败：${progress.message}"
        }

        // 8. FINISH
        reloadDerived()
        currentLastSync = clock()
        syncDao.putMeta(SyncMetaEntity("lastSyncAt", currentLastSync.toString()))
        val summary = SyncSummary(
            added = added,
            updated = updated,
            skipped = skipped,
            conflict = 0,
            keptLocal = loadExcluded().size,
            failed = failures.toList(),
        )
        persist("FINISH", "done")
        publish("同步完成", "done", summary = summary)
        return state
    }

    private fun localFile(path: String): File = File(filesRoot, path)

    private fun partFile(path: String): File = File(filesRoot, "$path.part")

    private fun relPath(file: File): String = file.relativeTo(filesRoot).invariantSeparatorsPath

    private fun localMediaFiles(): List<File> {
        val media = File(filesRoot, "media")
        if (!media.exists() || !media.isDirectory) return emptyList()
        return media.walkTopDown()
            .filter { it.isFile && !it.name.endsWith(".part") && !it.name.contains(".conflict-") }
            .toList()
    }

    suspend fun resolvePending(api: RemoteSyncApi, item: PendingItem, choice: PendingChoice): String? {
        val resolution = resolvePending(item, choice)
        val target = localFile(item.path)
        if (resolution.deleteLocalFile) {
            target.delete()
            partFile(item.path).delete()
        }
        if (resolution.removeBaseline) syncDao.removeBaseline(item.path)
        if (resolution.writeExclusion) {
            val now = clock()
            val size = if (target.exists()) target.length() else item.sizeBytes
            syncDao.upsertExclude(
                SyncExcludeEntity(item.path, true, now, "phone", sizeBytes = size, deletedAt = now, source = "phone"),
            )
            val post = api.postExclude(listOf(item.path to true), now)
            if (post is ApiResult.HttpError) return "电脑端写入排除失败：${post.message}"
            if (post is ApiResult.NetworkError) return "电脑端写入排除失败：${post.message}"
        }
        if (resolution.callUnreject) {
            val res = api.deleteRejected(item.path)
            if (res is ApiResult.HttpError) return "电脑端解除拒收失败：${res.message}"
            if (res is ApiResult.NetworkError) return "电脑端解除拒收失败：${res.message}"
        }
        if (resolution.uploadNext) {
            if (!target.exists()) {
                return "本地文件已不存在，无法传回电脑"
            }
            val outcome = api.uploadFile(
                path = item.path,
                file = target,
                shouldPause = { false },
                shouldCancel = { false },
                onBytes = {},
            )
            when (outcome) {
                is UploadOutcome.Completed -> {
                    syncDao.clearPending(item.path)
                    reloadAfterResolve(item.path)
                    return null
                }
                is UploadOutcome.Rejected -> {
                    syncDao.upsertPending(
                        SyncPendingEntity(item.path, PendingKind.UPLOAD_REJECTED.name, clock(), target.length(), null),
                    )
                    return "电脑拒收了该文件"
                }
                is UploadOutcome.Failed -> return "传回电脑失败：${outcome.message}"
                is UploadOutcome.Paused -> return "传回电脑中断：${outcome.message}"
                is UploadOutcome.Canceled -> return "传回电脑已取消"
            }
        }
        syncDao.clearPending(item.path)
        if (resolution.deleteLocalFile) {
            importDao.setMaterialSyncStateByPath(item.path, "pending", clock())
        }
        return null
    }

    private suspend fun reloadAfterResolve(path: String) {
        // 上传成功后把该路径从本地状态中清掉，下次清单即可对齐
        val file = localFile(path)
        if (file.exists()) {
            importDao.setMaterialSyncStateByPath(path, "synced", clock())
        }
    }

    suspend fun restoreExcluded(api: RemoteSyncApi, path: String): String? {
        val now = clock()
        syncDao.removeBaseline(path)
        val post = api.postExclude(listOf(path to false), now)
        if (post is ApiResult.HttpError) return "电脑端恢复同步失败：${post.message}"
        if (post is ApiResult.NetworkError) return "电脑端恢复同步失败：${post.message}"
        syncDao.deleteExclude(path)
        return null
    }

    /** 存储管理删除本地副本：先写排除记录 → 删文件 → 移除基线 → 更新素材状态；再回传排除给电脑 */
    suspend fun deleteLocalFiles(api: RemoteSyncApi?, entries: List<Pair<String, Long>>): String? {
        val now = clock()
        val payload = mutableListOf<Pair<String, Boolean>>()
        for ((path, sizeHint) in entries) {
            val target = localFile(path)
            val size = if (target.exists()) target.length() else sizeHint
            syncDao.upsertExclude(
                SyncExcludeEntity(path, true, now, "phone", sizeBytes = size, deletedAt = now, source = "phone"),
            )
            target.delete()
            partFile(path).delete()
            syncDao.removeBaseline(path)
            importDao.setMaterialSyncStateByPath(path, "pending", now)
            payload += path to true
        }
        if (api != null && payload.isNotEmpty()) {
            when (val post = api.postExclude(payload, now)) {
                is ApiResult.Ok -> Unit
                is ApiResult.HttpError -> return "本地已删除，但通知电脑端失败：${post.message}"
                is ApiResult.NetworkError -> return "本地已删除，但通知电脑端失败：${post.message}"
            }
        }
        return null
    }
}
