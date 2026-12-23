package com.keeper.playback

import androidx.room.Room
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

/**
 * B0 播放记录库结构验收：TC-B0-04、TC-B0-06、TC-B0-07（播放库侧）。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:266-340`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PlaybackSchemaTest {

    private lateinit var db: PlaybackDatabase

    private val moduleDir: File =
        generateSequence(File("").absoluteFile) { it.parentFile }
            .firstOrNull { File(it, "src/main/java").isDirectory }
            ?: error("找不到 app 模块目录，cwd=${File("").absolutePath}")

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), PlaybackDatabase::class.java)
            .allowMainThreadQueries()
            .build()
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B0-04 播放记录两表到位、列名逐字对齐
    @Test
    fun tc_b0_04_playbackTablesColumnsAndIndices() {
        val tables = tableNamesOf(db)
        assertTrue("缺 playback_record，现有=$tables", tables.contains("playback_record"))
        assertTrue("缺 playback_meta，现有=$tables", tables.contains("playback_meta"))

        assertEquals(
            listOf("ip_id", "position_ms", "duration_ms", "finished", "play_count", "dirty", "uploaded_at", "updated_at", "device_id", "origin"),
            columnNames("playback_record"),
        )
        assertEquals(listOf("key", "value"), columnNames("playback_meta"))
        assertEquals("'local'", defaultValue("playback_record", "origin"))

        val sql = tableSql("playback_record").uppercase()
        assertTrue("播放库不得建跨库外键", !sql.contains("FOREIGN KEY"))

        val indices = mutableListOf<String>()
        db.openHelper.readableDatabase
            .query("SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_record_updated','idx_record_dirty')")
            .use { c -> while (c.moveToNext()) indices += c.getString(0) }
        assertEquals("播放库索引缺项：$indices", 2, indices.size)
    }

    // TC-B0-06 exportSchema 为 true 且 schema JSON 落盘
    @Test
    fun tc_b0_06_exportSchemaAndJsonOnDisk() {
        // @Database 注解是编译期保留，运行期反射取不到，按源码文本与产物 JSON 判
        val source = File(moduleDir, "src/main/java/com/keeper/playback/PlaybackDatabase.kt").readText()
        assertTrue("exportSchema 必须为 true", source.contains("exportSchema = true"))
        assertTrue("不得写 exportSchema = false", !source.contains("exportSchema = false"))

        val gradle = File(moduleDir, "build.gradle.kts").readText()
        assertTrue("缺 room.schemaLocation 配置", gradle.contains("room.schemaLocation"))

        val json = File(moduleDir, "schemas").walkTopDown()
            .filter { it.isFile && it.name == "1.json" && it.path.contains("PlaybackDatabase") }
            .toList()
        assertTrue("播放库 schema JSON 未落盘（schemas/ 下找不到 1.json）", json.isNotEmpty())
    }

    // TC-B0-07 空库可建、关闭重开结构不变、版本号不抖
    @Test
    fun tc_b0_07_reopenIsIdempotent() {
        val dir = File(System.getProperty("java.io.tmpdir"), "keeper-playback-${System.nanoTime()}")
        assertTrue(dir.mkdirs())
        val path = File(dir, "keeper-playback.db").absolutePath

        var fileDb = Room.databaseBuilder(RuntimeEnvironment.getApplication(), PlaybackDatabase::class.java, path).build()
        val versionFirst = fileDb.openHelper.readableDatabase.version
        val tablesFirst = tableNamesOf(fileDb).sorted()
        fileDb.close()

        fileDb = Room.databaseBuilder(RuntimeEnvironment.getApplication(), PlaybackDatabase::class.java, path).build()
        val versionSecond = fileDb.openHelper.readableDatabase.version
        val tablesSecond = tableNamesOf(fileDb).sorted()
        fileDb.close()

        assertEquals(1, versionFirst)
        assertEquals(versionFirst, versionSecond)
        assertEquals(tablesFirst, tablesSecond)
        assertTrue(tablesFirst.contains("playback_record"))
    }

    // TC-B0-04 播放记录主键即 IP，同 IP 覆盖写只留一条
    @Test
    fun tc_b0_04b_upsertKeepsSingleRowPerIp() = runBlocking {
        val dao = db.playbackDao()
        dao.upsert(record("ip-1", positionMs = 1_000L, updatedAt = 1L))
        dao.upsert(record("ip-1", positionMs = 2_000L, updatedAt = 2L))
        assertEquals(2_000L, dao.get("ip-1")?.positionMs)
        db.openHelper.readableDatabase.query("SELECT COUNT(*) FROM playback_record").use { c ->
            c.moveToNext()
            assertEquals(1, c.getInt(0))
        }
    }

    private fun record(ipId: String, positionMs: Long, updatedAt: Long) = PlaybackRecordEntity(
        ipId = ipId,
        positionMs = positionMs,
        durationMs = 10_000L,
        finished = 0,
        playCount = 0,
        dirty = 1,
        uploadedAt = null,
        updatedAt = updatedAt,
        deviceId = null,
        origin = "local",
    )

    private fun tableNamesOf(database: PlaybackDatabase): List<String> {
        val names = mutableListOf<String>()
        database.openHelper.readableDatabase.query("SELECT name FROM sqlite_master WHERE type='table'").use { c ->
            while (c.moveToNext()) names += c.getString(0)
        }
        return names
    }

    private fun columnNames(table: String): List<String> {
        val names = mutableListOf<String>()
        db.openHelper.readableDatabase.query("PRAGMA table_info($table)").use { c ->
            while (c.moveToNext()) names += c.getString(1)
        }
        return names
    }

    private fun defaultValue(table: String, column: String): String? {
        db.openHelper.readableDatabase.query("PRAGMA table_info($table)").use { c ->
            while (c.moveToNext()) {
                if (c.getString(1) == column) return if (c.isNull(4)) null else c.getString(4)
            }
        }
        return null
    }

    private fun tableSql(table: String): String {
        db.openHelper.readableDatabase.query("SELECT sql FROM sqlite_master WHERE name='$table'").use { c ->
            if (c.moveToNext()) return c.getString(0) ?: ""
        }
        return ""
    }
}
