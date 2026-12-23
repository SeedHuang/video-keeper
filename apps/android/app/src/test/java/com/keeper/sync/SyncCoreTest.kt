package com.keeper.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncCoreTest {

    @Test
    fun `TC-B3-01 状态机只允许合法迁移`() {
        val sm = SyncStateMachine()
        assertEquals(TaskState.IDLE, sm.state)
        assertTrue(sm.to(TaskState.CONNECTING))
        assertTrue(sm.to(TaskState.RUNNING))
        sm.pause("network")
        assertEquals(TaskState.PAUSED, sm.state)
        assertEquals("network", sm.pauseReason)
        assertFalse(sm.to(TaskState.DONE))
        assertTrue(sm.to(TaskState.RUNNING))
        assertNull(sm.pauseReason)
        assertTrue(sm.to(TaskState.DONE))
        assertFalse(sm.to(TaskState.RUNNING))
    }

    @Test
    fun `TC-B3-02 阶段顺序固定且不可逆`() {
        val sm = SyncStateMachine()
        sm.to(TaskState.CONNECTING)
        sm.to(TaskState.RUNNING)
        assertTrue(sm.enter(Phase.DELETIONS))
        assertTrue(sm.enter(Phase.DOWN_CONFIG))
        assertFalse(sm.enter(Phase.PRECHECK))
        assertEquals(Phase.DOWN_CONFIG, sm.phase)
    }

    @Test
    fun `TC-B3-03 首同步只下行，之后有本地上行才进 UP`() {
        assertFalse(phasesFor(firstSync = true, hasLocalChanges = true).contains(Phase.UP))
        assertTrue(phasesFor(firstSync = false, hasLocalChanges = true).contains(Phase.UP))
        assertFalse(phasesFor(firstSync = false, hasLocalChanges = false).contains(Phase.UP))
        assertEquals(Phase.FINISH, phasesFor(true, false).last())
    }

    @Test
    fun `TC-B3-04 差异四步：只在 A 传、大小不同传、时间同跳过、其余比 hash`() {
        val remote = FileMeta("media/video/a.mp4", 100, 1000)
        assertEquals(Decision.SEND, decideDiff(null, remote, pending = false))
        assertEquals(Decision.EXCLUDED, decideDiff(null, remote, pending = true))
        assertEquals(Decision.SEND, decideDiff(remote.copy(size = 50), remote, false))
        assertEquals(Decision.SKIP, decideDiff(remote.copy(mtime = 1000), remote, false))
        assertEquals(Decision.NEED_HASH, decideDiff(remote.copy(mtime = 900), remote, false))
        assertEquals(Decision.SEND, decideDiff(remote.copy(mtime = 900), remote.copy(hash = "bb"), false, localHash = "aa"))
        assertEquals(Decision.SKIP, decideDiff(remote.copy(mtime = 900), remote.copy(hash = "hh"), false, localHash = "hh"))
    }

    @Test
    fun `TC-B3-05 基线按文件提交，删文件移除基线`() {
        val baseline = Baseline()
        baseline.commit("a.mp4", "h1")
        assertTrue(baseline.has("a.mp4"))
        baseline.remove("a.mp4")
        assertFalse(baseline.has("a.mp4"))
    }

    @Test
    fun `TC-B3-13 断点按文件记 offset，失败暂停后可续`() {
        val resume = ResumeStore()
        resume.save("big.mp4", 1024)
        assertEquals(1024, resume.offsetOf("big.mp4"))
        assertEquals(0, resume.offsetOf("other.mp4"))

        val sm = SyncStateMachine()
        sm.to(TaskState.CONNECTING)
        sm.to(TaskState.RUNNING)
        sm.pause("network")
        assertEquals(TaskState.PAUSED, sm.state)
        assertEquals(1024, resume.offsetOf("big.mp4"))

        sm.to(TaskState.CONNECTING)
        sm.to(TaskState.RUNNING)
        assertEquals(1024, resume.offsetOf("big.mp4"))
        resume.clear("big.mp4")
        assertEquals(0, resume.size())
    }

    @Test
    fun `TC-B3-23 merge 先比 dataVersion，再比 updatedAt，最后记 forked`() {
        val local = ShardVersion(3, 1000, "aaa")
        assertEquals(MergeOutcome.AcceptRemote, decideMerge(local, local.copy(dataVersion = 4)))
        assertEquals(MergeOutcome.KeepLocal, decideMerge(local, local.copy(dataVersion = 2)))
        assertEquals(MergeOutcome.AcceptRemote, decideMerge(local, local.copy(updatedAt = 2000)))
        assertEquals(MergeOutcome.KeepLocal, decideMerge(local, local.copy(updatedAt = 500)))
        assertEquals(MergeOutcome.KeepLocal, decideMerge(local, local.copy(hash = "aaa")))
        assertEquals(MergeOutcome.Forked, decideMerge(local, local.copy(hash = "bbb")))

        val log = ForkLog()
        log.record("ipinfo/data/library.json", "aaa", "bbb")
        assertEquals(1, log.records.size)
        assertEquals("bbb", log.records[0].remoteHash)
    }

    @Test
    fun `TC-B3-18 待确认 pcDeleted 三选一`() {
        val item = PendingItem("media/video/a.mp4", PendingKind.PC_DELETED)
        val delete = resolvePending(item, PendingChoice.DELETE_COPY)
        assertTrue(delete.deleteLocalFile)
        assertTrue(delete.writeExclusion)
        assertTrue(delete.removeBaseline)

        val keep = resolvePending(item, PendingChoice.KEEP_COPY)
        assertFalse(keep.deleteLocalFile)
        assertTrue(keep.writeExclusion)
        assertFalse(keep.removeBaseline)

        val sendBack = resolvePending(item, PendingChoice.SEND_BACK)
        assertTrue(sendBack.removeBaseline)
        assertTrue(sendBack.uploadNext)
        assertFalse(sendBack.writeExclusion)
    }

    @Test
    fun `TC-B3-19 待确认 uploadRejected 两选一`() {
        val item = PendingItem("media/video/b.mp4", PendingKind.UPLOAD_REJECTED)
        val reupload = resolvePending(item, PendingChoice.REUPLOAD)
        assertTrue(reupload.callUnreject)
        assertTrue(reupload.uploadNext)

        val keepNoUpload = resolvePending(item, PendingChoice.KEEP_NO_UPLOAD)
        assertTrue(keepNoUpload.writeExclusion)
        assertFalse(keepNoUpload.deleteLocalFile)
        assertFalse(keepNoUpload.callUnreject)
    }

    @Test
    fun `TC-B3-25 摘要口径：accepted 拆新增与更新，失败单列`() {
        val summary = SyncSummary(added = 3, updated = 2, skipped = 5, conflict = 1, keptLocal = 1, failed = listOf("x.mp4"))
        assertEquals(5, summary.accepted)
        assertEquals(5, summary.skipped)
        assertEquals(1, summary.failed.size)
    }

    @Test
    fun `TC-B3-21 排除清单晚者胜，同时间 excluded 优先`() {
        val local = listOf(ExcludeEntry("a.mp4", true, 1000), ExcludeEntry("b.mp4", false, 1000))
        val remote = listOf(
            ExcludeEntry("a.mp4", false, 900),
            ExcludeEntry("b.mp4", true, 1000),
            ExcludeEntry("c.mp4", true, 1000),
        )
        val merged = mergeExclude(local, remote)
        assertTrue(merged.first { it.path == "a.mp4" }.excluded)
        assertTrue(merged.first { it.path == "b.mp4" }.excluded)
        assertTrue(merged.first { it.path == "c.mp4" }.excluded)
    }

    @Test
    fun `TC-B3-25b 播放进度：位置晚者胜、计数取大`() {
        val merged = mergeProgress(
            listOf(ProgressEntry("ip_1", 5000, 3, 1000)),
            listOf(ProgressEntry("ip_1", 9000, 2, 2000), ProgressEntry("ip_2", 100, 1, 2000)),
        )
        assertEquals(9000, merged.first { it.ipId == "ip_1" }.positionMs)
        assertEquals(3, merged.first { it.ipId == "ip_1" }.count)
        assertEquals(2, merged.size)
    }
}
