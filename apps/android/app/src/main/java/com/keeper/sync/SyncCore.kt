package com.keeper.sync

/**
 * P4 同步内核的纯逻辑部分：状态机、阶段顺序、差异判定、断点、merge 与待确认。
 * 不含 Room / 网络：表结构与 IO 在 P6 接上，本层可全 JVM 单测。
 */

enum class Phase { PRECHECK, DELETIONS, DOWN_CONFIG, DOWN_IPINFO, DOWN_MEDIA, LOCAL_CHECK, UP, FINISH }

enum class TaskState { IDLE, CONNECTING, RUNNING, PAUSED, FAILED, DONE, CANCELED }

class SyncStateMachine {
    var state: TaskState = TaskState.IDLE
        private set
    var phase: Phase = Phase.PRECHECK
        private set
    var pauseReason: String? = null
        private set

    private val allowed: Map<TaskState, Set<TaskState>> = mapOf(
        TaskState.IDLE to setOf(TaskState.CONNECTING, TaskState.CANCELED),
        TaskState.CONNECTING to setOf(TaskState.RUNNING, TaskState.FAILED, TaskState.PAUSED, TaskState.CANCELED),
        TaskState.RUNNING to setOf(TaskState.PAUSED, TaskState.FAILED, TaskState.DONE, TaskState.CANCELED),
        TaskState.PAUSED to setOf(TaskState.CONNECTING, TaskState.CANCELED, TaskState.RUNNING),
        TaskState.FAILED to setOf(TaskState.CONNECTING, TaskState.CANCELED),
        TaskState.DONE to emptySet(),
        TaskState.CANCELED to emptySet(),
    )

    fun canGo(next: TaskState): Boolean = allowed[state]?.contains(next) == true

    fun to(next: TaskState): Boolean {
        if (!canGo(next)) return false
        state = next
        if (next != TaskState.PAUSED) pauseReason = null
        return true
    }

    fun enter(next: Phase): Boolean {
        if (state != TaskState.RUNNING) return false
        val order = Phase.values().toList()
        if (order.indexOf(next) < order.indexOf(phase)) return false
        phase = next
        return true
    }

    fun pause(reason: String) {
        if (to(TaskState.PAUSED)) pauseReason = reason
    }
}

/** 首同步只下行：阶段 2 直接跳过 */
fun phasesFor(firstSync: Boolean, hasLocalChanges: Boolean): List<Phase> {
    val base = mutableListOf(Phase.PRECHECK, Phase.DELETIONS, Phase.DOWN_CONFIG, Phase.DOWN_IPINFO, Phase.DOWN_MEDIA, Phase.LOCAL_CHECK)
    if (!firstSync && hasLocalChanges) base += Phase.UP
    base += Phase.FINISH
    return base
}

data class FileMeta(val path: String, val size: Long, val mtime: Long, val hash: String? = null)

enum class Decision { SEND, SKIP, NEED_HASH, EXCLUDED }

/** 四步判定：只在 A → 传；大小不同 → 传；大小同时间同 → 跳过；剩余比 hash */
fun decideDiff(local: FileMeta?, remote: FileMeta, pending: Boolean, localHash: String? = null): Decision {
    if (pending) return Decision.EXCLUDED
    if (local == null) return Decision.SEND
    if (local.size != remote.size) return Decision.SEND
    if (local.mtime == remote.mtime) return Decision.SKIP
    val lh = localHash ?: local.hash
    val rh = remote.hash
    if (lh != null && rh != null) return if (lh == rh) Decision.SKIP else Decision.SEND
    return Decision.NEED_HASH
}

/** 基线按文件提交：只有 commit 成功才写；删文件时移除 */
class Baseline(val entries: MutableMap<String, String> = mutableMapOf()) {
    fun commit(path: String, hash: String) {
        entries[path] = hash
    }

    fun remove(path: String) {
        entries.remove(path)
    }

    fun has(path: String): Boolean = entries.containsKey(path)
}

/** 断点：按文件记 offset，阶段之间互不影响 */
class ResumeStore(private val offsets: MutableMap<String, Long> = mutableMapOf()) {
    fun save(path: String, offset: Long) {
        offsets[path] = offset
    }

    fun offsetOf(path: String): Long = offsets[path] ?: 0L

    fun clear(path: String) {
        offsets.remove(path)
    }

    fun size(): Int = offsets.size
}

data class ShardVersion(val dataVersion: Int, val updatedAt: Long, val hash: String)

sealed class MergeOutcome {
    object AcceptRemote : MergeOutcome()
    object KeepLocal : MergeOutcome()
    object Forked : MergeOutcome()
}

/** dataVersion 高者胜 → 同版本比 updatedAt → 同版本同时间不同 hash 记分叉 */
fun decideMerge(local: ShardVersion, remote: ShardVersion): MergeOutcome = when {
    remote.dataVersion > local.dataVersion -> MergeOutcome.AcceptRemote
    remote.dataVersion < local.dataVersion -> MergeOutcome.KeepLocal
    remote.updatedAt > local.updatedAt -> MergeOutcome.AcceptRemote
    remote.updatedAt < local.updatedAt -> MergeOutcome.KeepLocal
    remote.hash == local.hash -> MergeOutcome.KeepLocal
    else -> MergeOutcome.Forked
}

enum class PendingKind { PC_DELETED, UPLOAD_REJECTED }

enum class PendingChoice { DELETE_COPY, KEEP_COPY, SEND_BACK, REUPLOAD, KEEP_NO_UPLOAD }

data class PendingItem(
    val path: String,
    val kind: PendingKind,
    val sizeBytes: Long = 0,
    val eventAt: Long = 0,
)

/** 非同步列表条目：路径、大小、删除时间、来源（phone / pc） */
data class ExcludedItem(
    val path: String,
    val sizeBytes: Long,
    val deletedAt: Long,
    val source: String,
)

data class PendingResolution(
    val deleteLocalFile: Boolean = false,
    val writeExclusion: Boolean = false,
    val removeBaseline: Boolean = false,
    val callUnreject: Boolean = false,
    val uploadNext: Boolean = false,
)

fun resolvePending(item: PendingItem, choice: PendingChoice): PendingResolution = when (item.kind) {
    PendingKind.PC_DELETED -> when (choice) {
        PendingChoice.DELETE_COPY -> PendingResolution(
            deleteLocalFile = true,
            writeExclusion = true,
            removeBaseline = true,
        )
        PendingChoice.KEEP_COPY -> PendingResolution(writeExclusion = true)
        PendingChoice.SEND_BACK -> PendingResolution(removeBaseline = true, uploadNext = true)
        else -> PendingResolution()
    }
    PendingKind.UPLOAD_REJECTED -> when (choice) {
        PendingChoice.REUPLOAD -> PendingResolution(callUnreject = true, uploadNext = true)
        PendingChoice.KEEP_NO_UPLOAD -> PendingResolution(writeExclusion = true)
        else -> PendingResolution()
    }
}

data class ExcludeEntry(val path: String, val excluded: Boolean, val updatedAt: Long)

/** 排除清单条目级合并：晚者胜；同时间 excluded 优先 */
fun mergeExclude(local: List<ExcludeEntry>, remote: List<ExcludeEntry>): List<ExcludeEntry> {
    val map = local.associateBy { it.path }.toMutableMap()
    for (entry in remote) {
        val prev = map[entry.path]
        if (prev == null) {
            map[entry.path] = entry
            continue
        }
        if (entry.updatedAt > prev.updatedAt) {
            map[entry.path] = entry
        } else if (entry.updatedAt == prev.updatedAt && entry.excluded && !prev.excluded) {
            map[entry.path] = entry
        }
    }
    return map.values.sortedBy { it.path }
}

data class ProgressEntry(val ipId: String, val positionMs: Long, val count: Int, val updatedAt: Long)

fun mergeProgress(local: List<ProgressEntry>, remote: List<ProgressEntry>): List<ProgressEntry> {
    val map = local.associateBy { it.ipId }.toMutableMap()
    for (entry in remote) {
        val prev = map[entry.ipId]
        if (prev == null) {
            map[entry.ipId] = entry
        } else if (entry.updatedAt > prev.updatedAt) {
            map[entry.ipId] = entry.copy(count = maxOf(entry.count, prev.count))
        } else {
            map[entry.ipId] = prev.copy(count = maxOf(entry.count, prev.count))
        }
    }
    return map.values.sortedBy { it.ipId }
}

data class ConflictRecord(val path: String, val keptLocalHash: String, val remoteHash: String)

/** 分叉只留痕，不裁决；两份文件都保留 */
class ForkLog {
    val records = mutableListOf<ConflictRecord>()

    fun record(path: String, localHash: String, remoteHash: String) {
        records.add(ConflictRecord(path, localHash, remoteHash))
    }
}

data class SyncSummary(
    val added: Int,
    val updated: Int,
    val skipped: Int,
    val conflict: Int,
    val keptLocal: Int,
    val failed: List<String>,
) {
    val accepted: Int get() = added + updated
}
