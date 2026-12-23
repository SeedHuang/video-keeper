package com.keeper.ui.sync

import com.keeper.sync.PendingItem
import com.keeper.sync.PendingKind
import com.keeper.sync.SyncSummary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncUiStateTest {

    @Test
    fun `TC-B3-23 进度按字节算，总量为 0 时不编造`() {
        assertEquals(50, progressPercent(50, 100))
        assertEquals(0, progressPercent(0, 0))
        assertEquals(100, progressPercent(200, 100))
        assertEquals("1.0 KB", formatBytes(1024))
        assertEquals("0 B", formatBytes(0))
    }

    @Test
    fun `TC-B3-23b 计数行三项分开写`() {
        val state = SyncUiState(okCount = 3, skipCount = 5, failCount = 1)
        assertEquals("成功 3 · 跳过 5 · 失败 1", countsLine(state))
    }

    @Test
    fun `TC-B3-24 摘要四项不混用：conflict 不计入 accepted`() {
        val lines = summaryLines(SyncSummary(added = 3, updated = 2, skipped = 5, conflict = 1, keptLocal = 1, failed = listOf("x")))
        assertEquals("已接受 5（新增 3 · 更新 2）", lines[0])
        assertEquals("冲突 1", lines[2])
        assertEquals("保留本地 1", lines[3])
        assertFalse(lines[0].contains("冲突"))
    }

    @Test
    fun `TC-B3-20 待确认不进失败列表`() {
        val state = SyncUiState(
            failures = listOf("media/video/bad.mp4"),
            pending = listOf(PendingItem("media/video/gone.mp4", PendingKind.PC_DELETED)),
        )
        assertEquals(1, failuresView(state).size)
        assertFalse(failuresView(state).any { it.contains("gone.mp4") })
        assertEquals(1, pendingView(state).size)
        assertTrue(pendingView(state)[0].contains("PC_DELETED"))
    }

    @Test
    fun `TC-B3-21 自动了结：拒收已解除或 manifest 又出现`() {
        val pending = listOf(
            PendingItem("media/video/a.mp4", PendingKind.UPLOAD_REJECTED),
            PendingItem("media/video/b.mp4", PendingKind.UPLOAD_REJECTED),
            PendingItem("media/video/c.mp4", PendingKind.PC_DELETED),
        )
        val resolved = autoResolvedPaths(
            pending,
            manifestPaths = setOf("media/video/c.mp4"),
            rejectedPaths = setOf("media/video/b.mp4"),
        )
        assertEquals(listOf("media/video/a.mp4", "media/video/c.mp4"), resolved)
        assertFalse(resolved.contains("media/video/b.mp4"))
    }
}
