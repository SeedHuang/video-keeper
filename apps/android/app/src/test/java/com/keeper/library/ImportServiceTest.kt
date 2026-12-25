package com.keeper.library

import androidx.room.Room
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import com.keeper.library.db.KeeperLibraryDatabase

/**
 * B1 导入器验收：TC-B1-01..04 与 TC-B0-11 的行数一致性重建。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:418-493`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ImportServiceTest {

    private lateinit var db: KeeperLibraryDatabase
    private lateinit var service: ImportService
    private val dao get() = db.importDao()

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        service = ImportService(db) { FIXED_NOW }
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B1-01 同版本二次导入不写行、不重建 FTS
    @Test
    fun tc_b1_01_sameVersionIsNoop() = runBlocking {
        val json = fragment(
            nodes = listOf(node("ip-1", "星际穿越", 111L), node("ip-2", "沙丘", 222L), node("ip-3", "降临", 333L)),
            materials = listOf(material("m-1", "ip-1"), material("m-2", "ip-2")),
        )

        val first = service.importFragment(FragmentType.IP, "v1", json)
        assertTrue("首次导入必须 Accepted，实得 $first", first is ImportResult.Accepted)
        assertEquals("v1", (first as ImportResult.Accepted).fragmentVersion)
        val baseline = counts()
        assertEquals(listOf(3, 0, 2, 2, 3), baseline)
        val maxUpdated = dao.maxNodeUpdatedAt()

        val second = service.importFragment(FragmentType.IP, "v1", json)
        assertTrue("同版本必须早退，实得 $second", second is ImportResult.Accepted)
        assertEquals(0, (second as ImportResult.Accepted).written)
        assertEquals("同版本不得改行", baseline, counts())
        assertEquals("时间戳不得抖", maxUpdated, dao.maxNodeUpdatedAt())
        assertEquals("v1", dao.getMeta("fragmentVersion:ip"))
    }

    // TC-B1-02 坏分片整片回滚：行数、版本、FTS 行数三者都不变
    @Test
    fun tc_b1_02_badFragmentRollsBackWholeSlice() = runBlocking {
        val good = fragment(nodes = listOf(node("ip-1", "星际穿越", 111L), node("ip-2", "沙丘", 222L)))
        service.importFragment(FragmentType.IP, "v1", good)
        val baseline = counts()
        val versionBefore = dao.getMeta("fragmentVersion:ip")

        val bad = fragment(
            nodes = listOf(
                node("ip-1", "星际穿越", 111L),
                node("ip-2", "沙丘", 222L),
                """{"id":"ip-3","kind":"movie","content_type":"movie","zh_name":null}""",
            ),
        )
        val result = service.importFragment(FragmentType.IP, "v2", bad)
        assertTrue("坏片必须 Rejected，实得 $result", result is ImportResult.Rejected)
        assertEquals(RejectCode.CONSTRAINT_FAILED, (result as ImportResult.Rejected).code)

        assertEquals("五个行数都不许变", baseline, counts())
        assertEquals("版本不许前移", versionBefore, dao.getMeta("fragmentVersion:ip"))
        assertEquals("v1", dao.getMeta("fragmentVersion:ip"))
    }

    // TC-B1-03 分片格式非法返回 Rejected，三类 code 互不相同，库不动
    @Test
    fun tc_b1_03_invalidInputRejectedWithoutWrites() = runBlocking {
        service.importFragment(FragmentType.IP, "v1", fragment(nodes = listOf(node("ip-1", "星际穿越", 111L))))
        val baseline = counts()

        val notJson = service.importFragment(FragmentType.IP, "v2", "{not json")
        val missingKey = service.importFragment(FragmentType.IP, "v2", """{"schemaVersion":"2","edges":[]}""")
        val wrongMaterials = service.importFragment(FragmentType.IP, "v2", """{"schemaVersion":"2","ip":[],"materials":"oops"}""")

        val codes = listOf(notJson, missingKey, wrongMaterials).map {
            assertTrue("非法输入必须 Rejected，实得 $it", it is ImportResult.Rejected)
            (it as ImportResult.Rejected).also { r ->
                assertTrue("reason 不能为空", r.reason.isNotBlank())
            }.code
        }
        assertEquals(listOf(RejectCode.NOT_JSON, RejectCode.MISSING_IP_KEY, RejectCode.MATERIALS_NOT_ARRAY), codes)
        assertEquals("三类 code 必须互不相同", 3, codes.toSet().size)
        assertNotEquals(RejectCode.NOT_JSON, RejectCode.MISSING_IP_KEY)

        assertEquals("非法输入不得写行", baseline, counts())
        assertEquals("非法输入不得前移版本", "v1", dao.getMeta("fragmentVersion:ip"))
    }

    // TC-B1-04 空分片（0 条）导入成功且只写版本、不动 FTS
    @Test
    fun tc_b1_04_emptyFragmentOnlyAdvancesVersion() = runBlocking {
        service.importFragment(FragmentType.IP, "v1", fragment(nodes = listOf(node("ip-1", "星际穿越", 111L))))
        val baseline = counts()

        val accepted = service.importFragment(FragmentType.IP, "v3", fragment(nodes = emptyList()))
        assertTrue("空片必须 Accepted，实得 $accepted", accepted is ImportResult.Accepted)
        assertEquals("v3", (accepted as ImportResult.Accepted).fragmentVersion)
        assertEquals("空片不清库", baseline, counts())
        assertEquals("v3", dao.getMeta("fragmentVersion:ip"))

        val again = service.importFragment(FragmentType.IP, "v3", fragment(nodes = emptyList()))
        assertEquals(0, (again as ImportResult.Accepted).written)
        assertEquals(baseline, counts())
    }

    // TC-B0-11 FTS 与主表行数不一致时按类型重建到一致
    @Test
    fun tc_b0_11_verifyFtsRebuildsToSameRowCount() = runBlocking {
        service.importFragment(
            FragmentType.IP,
            "v1",
            fragment(nodes = listOf(node("ip-1", "星际穿越", 111L), node("ip-2", "星际迷航", 222L), node("ip-3", "行尸走肉", 333L))),
        )
        assertEquals(3, dao.countFts())
        assertEquals(FtsCheck.Ok(3), service.verifyFts())

        db.searchDao().deleteByIp("ip-2")
        assertEquals(2, dao.countFts())

        val rebuilt = service.verifyFts()
        assertTrue("行数不一致必须重建，实得 $rebuilt", rebuilt is FtsCheck.Rebuilt)
        assertEquals(3, dao.countFts())
        assertEquals(dao.countNodes(), dao.countFts())
    }

    private suspend fun counts(): List<Int> = listOf(
        dao.countNodes(),
        dao.countEdges(),
        dao.countMaterials(),
        dao.countBindings(),
        dao.countFts(),
    )

    // TC-043 导入 schemaVersion=2 分片：ip_node 新列与 cast_pair 落库
    @Test
    fun tc_043_schemaVersion2FragmentWritesNewFields() = runBlocking {
        val json = """{
          "schemaVersion":"2",
          "ip_node":[
            {"id":"ip-ep1","kind":"episode","content_type":"episode","zh_name":"张启山出场","foreign_name":"Nine Gates","poster":"p.jpg","num":1,"is_character":0,"year":2024,"overview":"本集简介","air_date":"2024-05-01","created_at":1,"updated_at":1},
            {"id":"per-1","kind":"person","zh_name":"甲","is_character":0},
            {"id":"char-1","kind":"person","zh_name":"张启山","is_character":1}
          ],
          "ip_edge":[{"parent_id":"ip-season-1","child_id":"ip-ep1","relation":"season_episode","ord":1}],
          "cast_pair":[{"id":"cp-1","ip_id":"ip-ep1","character_id":"char-1","actor_id":"per-1","role":"lead","ord":1}]
        }"""
        val result = service.importFragment(FragmentType.IP, "v2", json)
        assertTrue("schemaVersion=2 必须 Accepted，实得 $result", result is ImportResult.Accepted)
        val node = db.libraryDao().getIp("ip-ep1")
        assertEquals(2024, node?.year)
        assertEquals("本集简介", node?.overview)
        assertEquals("2024-05-01", node?.airDate)
        assertEquals(1, dao.countEdges())
        assertEquals(1, dao.countCastPairs())
        val cursor = db.openHelper.readableDatabase.query("SELECT character_id, actor_id, role, ord FROM cast_pair WHERE id='cp-1'")
        cursor.use {
            assertTrue(it.moveToFirst())
            assertEquals("char-1", it.getString(0))
            assertEquals("per-1", it.getString(1))
            assertEquals("lead", it.getString(2))
            assertEquals(1, it.getInt(3))
        }
    }

    // TC-044 未知 / 缺失 / null schemaVersion 一律拒绝且不写半库
    @Test
    fun tc_044_unknownSchemaVersionRejected() = runBlocking {
        service.importFragment(FragmentType.IP, "v0", fragment(nodes = listOf(node("ip-1", "星际穿越", 111L))))
        val baseline = counts()
        val badCases = listOf(
            """{"schemaVersion":"3","ip":[]}""",
            """{"schemaVersion":"1","ip":[]}""",
            """{"ip":[]}""",
            """{"schemaVersion":null,"ip":[]}""",
            """{"schemaVersion":2,"ip":[]}""",
        )
        for (bad in badCases) {
            val result = service.importFragment(FragmentType.IP, "v2", bad)
            assertTrue("未知版本必须 Rejected：$bad 实得 $result", result is ImportResult.Rejected)
            assertEquals(RejectCode.UNKNOWN_SCHEMA_VERSION, (result as ImportResult.Rejected).code)
            assertTrue("reason 不能为空", result.reason.isNotBlank())
        }
        assertEquals("unknown schema rejected: 行数不变", baseline, counts())
        assertEquals("unknown schema rejected: 版本不前移", "v0", dao.getMeta("fragmentVersion:ip"))
    }

    // TC-047 同 fragmentVersion 重复导入跳过
    @Test
    fun tc_047_sameFragmentVersionSkipped() = runBlocking {
        val json = fragment(nodes = listOf(node("ip-1", "星际穿越", 111L)))
        val first = service.importFragment(FragmentType.IP, "v9", json)
        assertTrue(first is ImportResult.Accepted)
        val baseline = counts()
        val second = service.importFragment(FragmentType.IP, "v9", json)
        assertTrue(second is ImportResult.Accepted)
        assertEquals(0, (second as ImportResult.Accepted).written)
        assertEquals("same version skipped: 行数不变", baseline, counts())
        assertEquals("v9", dao.getMeta("fragmentVersion:ip"))
    }

    private fun fragment(
        nodes: List<String>,
        materials: List<String> = emptyList(),
        edges: List<String> = emptyList(),
    ): String = """{"schemaVersion":"2","ip":[${nodes.joinToString(",")}],"edges":[${edges.joinToString(",")}],"materials":[${materials.joinToString(",")}]}"""

    private fun node(id: String, name: String, updatedAt: Long): String =
        """{"id":"$id","kind":"movie","content_type":"movie","zh_name":"$name","foreign_name":"F-$id","pinyin":"xing ji","initials":"xj","created_at":$updatedAt,"updated_at":$updatedAt}"""

    private fun material(id: String, ipId: String): String =
        """{"id":"$id","kind":"video","format":"MP4","name":"$id.mp4","path":"media/video/$id.mp4","size_bytes":100,"duration_ms":1000,"hash":"h-$id","is_director":0,"ip_id":"$ipId","role":"primary","ord":0}"""

    private companion object {
        const val FIXED_NOW = 1_700_000_000_000L
    }
}
