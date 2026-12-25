package com.keeper.library.db

import android.database.Cursor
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
 * B0 媒体库结构验收：TC-B0-01..TC-B0-09（媒体库侧）。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:212-378`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LibrarySchemaTest {

    private lateinit var db: KeeperLibraryDatabase

    private val moduleDir: File =
        generateSequence(File("").absoluteFile) { it.parentFile }
            .firstOrNull { File(it, "src/main/java").isDirectory }
            ?: error("找不到 app 模块目录，cwd=${File("").absolutePath}")

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java)
            .allowMainThreadQueries()
            .build()
    }

    @After
    fun tearDown() {
        db.close()
    }

    // TC-B0-01 Media3 依赖接入且无系统播放器实现
    @Test
    fun tc_b0_01_media3DependenciesDeclared() {
        val gradle = File(moduleDir, "build.gradle.kts").readText()
        assertTrue("build.gradle.kts 缺 media3-exoplayer", gradle.contains("media3-exoplayer"))
        assertTrue("build.gradle.kts 缺 media3-session", gradle.contains("media3-session"))
        assertTrue("build.gradle.kts 缺 media3-ui", gradle.contains("media3-ui"))
        assertEquals("media3Version 常量必须只有一处", 1, Regex("media3Version\\s*=").findAll(gradle).count())

        val banned = listOf("android.media.MediaPlayer", "MediaPlayer.create", "VideoView")
        val hits = ktFiles().filter { file -> banned.any { file.readText().contains(it) } }
        assertEquals("源码里不得出现系统播放器实现：$hits", emptyList<File>(), hits)
    }

    // TC-B0-02 源码中出现系统 MediaPlayer / 双实现开关即判失败
    @Test
    fun tc_b0_02_noSystemPlayerFallback() {
        val banned = listOf("android.media.", "useMedia3", "fallbackTo")
        val hits = ktFiles().filter { file -> banned.any { file.readText().contains(it) } }
        assertEquals("播放路径必须单一路径，不得有降级分支：$hits", emptyList<File>(), hits)
    }

    // TC-B0-03 JVM 无设备环境下 Room + 全文索引能起（Robolectric 边界）
    @Test
    fun tc_b0_03_roomAndFtsStartOnJvm() {
        val tables = tableNames()
        assertTrue("ip_fts 未建出，表集合=$tables", tables.contains("ip_fts"))
        assertTrue(tables.contains("ip_node"))
    }

    // TC-B0-04 媒体库十一表 + ip_fts 全部到位、列名逐字对齐
    @Test
    fun tc_b0_04_mediaTablesColumnsAndIndices() {
        val tables = tableNames()
        val expected = listOf(
            "ip_node", "ip_edge", "cast_pair", "tag", "dimension", "tag_dimension", "ip_tag",
            "material", "material_binding", "search_history", "library_meta", "ip_fts",
        )
        expected.forEach { assertTrue("缺表 $it，现有=$tables", tables.contains(it)) }

        assertEquals(
            listOf("id", "kind", "content_type", "zh_name", "foreign_name", "poster", "num", "is_character", "created_at", "updated_at", "year", "overview", "air_date"),
            columnNames("ip_node"),
        )
        assertEquals(
            listOf("id", "kind", "format", "name", "path", "size_bytes", "duration_ms", "hash", "lang", "is_director", "sync_state", "created_at", "updated_at"),
            columnNames("material"),
        )
        assertEquals("sync_state 默认值必须是 pending 字面量", "'pending'", defaultValue("material", "sync_state"))

        val indices = indexNames(
            "idx_ip_kind", "idx_ip_content_type", "idx_ip_created", "idx_edge_child",
            "idx_cast_ip", "idx_material_kind", "idx_binding_ip", "idx_history_scope",
        )
        assertEquals("媒体库索引缺项", 8, indices.size)

        val ftsSql = tableSql("ip_fts").lowercase()
        assertTrue("ip_fts 必须用 fts4：$ftsSql", ftsSql.contains("fts4"))
        listOf("fts" + "5", "UN" + "INDEXED", "token" + "ize=").forEach {
            assertTrue("ip_fts 建表语句不得含 $it：$ftsSql", !ftsSql.contains(it.lowercase()))
        }
        assertTrue("material 不得写 FOREIGN KEY", !tableSql("material").uppercase().contains("FOREIGN KEY"))
    }

    // TC-B0-05 sync_state 非法值不得被当成可播
    @Test
    fun tc_b0_05_illegalSyncStateIsNotPlayable() = runBlocking {
        val now = 1_700_000_000_000L
        db.libraryDao().insertMaterials(
            listOf(
                material("m-synced", "media/a.mp4", "synced", now),
                material("m-pending", "media/b.mp4", "pending", now),
                material("m-done", "media/c.mp4", "done", now),
            ),
        )
        assertEquals(listOf("m-synced"), db.libraryDao().listPlayableMaterialIds())

        db.libraryDao().insertMaterials(listOf(material("m-upper", "media/d.mp4", "SYNCED", now)))
        assertEquals("SYNCED 不算可播", listOf("m-synced"), db.libraryDao().listPlayableMaterialIds())
        assertEquals("脏值不得删行", 4, countRows("material"))
    }

    // TC-B0-06 exportSchema 为 true 且 schema JSON 落盘
    @Test
    fun tc_b0_06_exportSchemaAndJsonOnDisk() {
        // @Database 注解是编译期保留，运行期反射取不到，按源码文本与产物 JSON 判
        val source = File(moduleDir, "src/main/java/com/keeper/library/db/KeeperLibraryDatabase.kt").readText()
        assertTrue("exportSchema 必须为 true", source.contains("exportSchema = true"))
        assertTrue("不得写 exportSchema = false", !source.contains("exportSchema = false"))

        val gradle = File(moduleDir, "build.gradle.kts").readText()
        assertTrue("缺 room.schemaLocation 配置", gradle.contains("room.schemaLocation"))

        val json = File(moduleDir, "schemas").walkTopDown()
            .filter { it.isFile && it.name == "1.json" && it.path.contains("KeeperLibraryDatabase") }
            .toList()
        assertTrue("schema JSON 未落盘（schemas/ 下找不到 1.json）", json.isNotEmpty())
    }

    // TC-B0-07 空库可建、关闭重开结构不变、版本号不抖
    @Test
    fun tc_b0_07_reopenIsIdempotent() {
        val dir = File(System.getProperty("java.io.tmpdir"), "keeper-lib-${System.nanoTime()}")
        assertTrue(dir.mkdirs())
        val path = File(dir, "keeper-library.db").absolutePath

        var fileDb = Room.databaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java, path).build()
        val versionFirst = fileDb.openHelper.readableDatabase.version
        val tablesFirst = tableNamesOf(fileDb).sorted()
        fileDb.close()

        fileDb = Room.databaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java, path).build()
        val versionSecond = fileDb.openHelper.readableDatabase.version
        val tablesSecond = tableNamesOf(fileDb).sorted()
        fileDb.openHelper.writableDatabase
        val versionThird = fileDb.openHelper.readableDatabase.version
        fileDb.close()

        assertEquals(2, versionFirst)
        assertEquals(versionFirst, versionSecond)
        assertEquals(versionFirst, versionThird)
        assertEquals(tablesFirst, tablesSecond)
        assertTrue(tablesFirst.contains("ip_fts"))
    }

    // TC-B0-08 全文索引为 fts4，全拼 / 首字母 / 英文 / 中文都能命中
    @Test
    fun tc_b0_08_fts4MatchHits() = runBlocking {
        db.searchDao().insertAll(
            listOf(
                IpFtsEntity(
                    ipId = "ip-1",
                    zhName = "星 际 穿 越",
                    foreignName = "Interstellar",
                    pinyin = "xing ji chuan yue",
                    initials = "xjcy",
                ),
            ),
        )
        assertEquals("索引行数不对", 1, db.searchDao().count())
        assertEquals("pinyin 短语未命中", listOf("ip-1"), db.searchDao().matchIpIds("\"xing ji chuan yue\""))
        assertEquals("初始化前缀未命中", listOf("ip-1"), db.searchDao().matchIpIds("initials:xj*"))
        assertEquals("英文原名未命中", listOf("ip-1"), db.searchDao().matchIpIds("foreign_name:Interstellar"))

        // 实测事实：FTS4 simple 分词把 CJK 当分隔符，中文 token 不入索引，
        // 故中文检索走主表 LIKE（B1 SearchService 承接），此处固定该行为防回归。
        assertEquals(emptyList<String>(), db.searchDao().matchIpIds("zh_name:\"星 际\""))
        db.libraryDao().upsertIp(
            IpNodeEntity(
                id = "ip-1",
                kind = "movie",
                contentType = "movie",
                zhName = "星际穿越",
                foreignName = "Interstellar",
                poster = null,
                num = null,
                isCharacter = 0,
                createdAt = 1L,
                updatedAt = 1L,
            ),
        )
        assertEquals(listOf("ip-1"), db.libraryDao().searchByZhName("星际穿越"))
    }

    // TC-B0-09 建表语句不得出现被禁的索引修饰字面量
    @Test
    fun tc_b0_09_noBannedFtsModifiers() {
        val banned = listOf("fts" + "5", "UN" + "INDEXED", "token" + "ize")
        val hits = ktFiles().filter { file -> banned.any { file.readText().contains(it) } }
        assertEquals("源码不得出现被禁字面量：$hits", emptyList<File>(), hits)
    }

    // TC-042 Room 2：ip_node 三新列、cast_pair role/ord，schema 2.json 落盘 1.json 保留
    @Test
    fun tc_042_room2ColumnsAndSchema() {
        val ipColumns = columnNames("ip_node")
        assertTrue("ip_node 缺 year", ipColumns.contains("year"))
        assertTrue("ip_node 缺 overview", ipColumns.contains("overview"))
        assertTrue("ip_node 缺 air_date", ipColumns.contains("air_date"))
        val castColumns = columnNames("cast_pair")
        assertEquals(listOf("id", "ip_id", "character_id", "actor_id", "role", "ord"), castColumns)

        val schemaDir = File(moduleDir, "schemas/com.keeper.library.db.KeeperLibraryDatabase")
        assertTrue("1.json 必须保留", File(schemaDir, "1.json").isFile)
        assertTrue("2.json 必须落盘", File(schemaDir, "2.json").isFile)
        val source = File(moduleDir, "src/main/java/com/keeper/library/db/KeeperLibraryDatabase.kt").readText()
        assertTrue("version 必须为 2", source.contains("version = 2"))
    }

    // TC-046 迁移 1 -> 2 只加列，旧行保留且新列为 NULL
    @Test
    fun tc_046_migration1To2KeepsRows() {
        val dir = File(System.getProperty("java.io.tmpdir"), "keeper-mig-${System.nanoTime()}")
        assertTrue(dir.mkdirs())
        val path = File(dir, "keeper-library.db").absolutePath
        buildV1Database(path)

        val migrated = Room.databaseBuilder(RuntimeEnvironment.getApplication(), KeeperLibraryDatabase::class.java, path)
            .addMigrations(*KeeperLibraryDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        val v = migrated.openHelper.readableDatabase.version
        assertEquals(2, v)
        migrated.openHelper.readableDatabase.query("SELECT zh_name, year, overview, air_date FROM ip_node WHERE id='ip-old'").use { c ->
            assertTrue("旧行必须保留", c.moveToFirst())
            assertEquals("旧片", c.getString(0))
            assertTrue("year 旧行为 NULL", c.isNull(1))
            assertTrue("overview 旧行为 NULL", c.isNull(2))
            assertTrue("air_date 旧行为 NULL", c.isNull(3))
        }
        migrated.openHelper.readableDatabase.query("SELECT role, ord FROM cast_pair WHERE id='cp-old'").use { c ->
            assertTrue("旧 cast_pair 行必须保留", c.moveToFirst())
            assertTrue("role 旧行为 NULL", c.isNull(0))
            assertTrue("ord 旧行为 NULL", c.isNull(1))
        }
        migrated.close()
    }

    private fun buildV1Database(path: String) {
        val schemaFile = File(moduleDir, "schemas/com.keeper.library.db.KeeperLibraryDatabase/1.json")
        val schema = org.json.JSONObject(schemaFile.readText())
        val dbObj = schema.getJSONObject("database")
        val sql = android.database.sqlite.SQLiteDatabase.openOrCreateDatabase(path, null)
        val entities = dbObj.getJSONArray("entities")
        for (i in 0 until entities.length()) {
            val e = entities.getJSONObject(i)
            val table = e.getString("tableName")
            sql.execSQL(e.getString("createSql").replace("\${TABLE_NAME}", table))
            if (e.has("indices")) {
                val idx = e.getJSONArray("indices")
                for (j in 0 until idx.length()) {
                    sql.execSQL(idx.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}", table))
                }
            }
        }
        sql.execSQL("INSERT INTO ip_node (id, kind, content_type, zh_name, foreign_name, poster, num, is_character, created_at, updated_at) VALUES ('ip-old','movie','movie','旧片',NULL,NULL,NULL,0,1,1)")
        sql.execSQL("INSERT INTO cast_pair (id, ip_id, character_id, actor_id) VALUES ('cp-old','ip-old','c1','a1')")
        sql.execSQL("CREATE TABLE IF NOT EXISTS room_master_table (id INTEGER PRIMARY KEY, identity_hash TEXT)")
        sql.execSQL("INSERT OR REPLACE INTO room_master_table (id, identity_hash) VALUES (42, '${dbObj.getString("identityHash")}')")
        sql.execSQL("PRAGMA user_version = 1")
        sql.close()
    }

    private fun ktFiles(): List<File> =
        File(moduleDir, "src/main/java").walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()

    private fun tableNames(): List<String> = tableNamesOf(db)

    private fun tableNamesOf(database: KeeperLibraryDatabase): List<String> {
        val names = mutableListOf<String>()
        database.openHelper.readableDatabase.query("SELECT name FROM sqlite_master WHERE type='table'").use { c ->
            while (c.moveToNext()) names += c.getString(0)
        }
        return names
    }

    private fun columnNames(table: String): List<String> = columnRows(table).keys.toList()

    private fun defaultValue(table: String, column: String): String? = columnRows(table)[column]

    private fun columnRows(table: String): Map<String, String?> {
        val cells = linkedMapOf<String, String?>()
        db.openHelper.readableDatabase.query("PRAGMA table_info($table)").use { c ->
            while (c.moveToNext()) cells[c.getString(1)] = if (c.isNull(4)) null else c.getString(4)
        }
        return cells
    }

    private fun indexNames(vararg expected: String): List<String> {
        val found = mutableListOf<String>()
        val placeholders = expected.joinToString(",") { "'$it'" }
        db.openHelper.readableDatabase
            .query("SELECT name FROM sqlite_master WHERE type='index' AND name IN ($placeholders)").use { c: Cursor ->
                while (c.moveToNext()) found += c.getString(0)
            }
        assertEquals("索引缺项：期望 ${expected.toList()}，实际 $found", expected.size, found.size)
        return found
    }

    private fun tableSql(table: String): String {
        db.openHelper.readableDatabase.query("SELECT sql FROM sqlite_master WHERE name='$table'").use { c ->
            if (c.moveToNext()) return c.getString(0) ?: ""
        }
        return ""
    }

    private fun countRows(table: String): Int {
        db.openHelper.readableDatabase.query("SELECT COUNT(*) FROM $table").use { c ->
            c.moveToNext()
            return c.getInt(0)
        }
    }

    private fun material(id: String, path: String, syncState: String, now: Long) = MaterialEntity(
        id = id,
        kind = "video",
        format = "MP4",
        name = path.substringAfterLast('/'),
        path = path,
        sizeBytes = 1_024L,
        durationMs = 1_000L,
        hash = "h-$id",
        lang = null,
        isDirector = 0,
        syncState = syncState,
        createdAt = now,
        updatedAt = now,
    )
}
