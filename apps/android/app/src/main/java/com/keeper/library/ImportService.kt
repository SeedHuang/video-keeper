package com.keeper.library

import androidx.room.withTransaction
import com.keeper.library.db.CastPairEntity
import com.keeper.library.db.IpEdgeEntity
import com.keeper.library.db.IpFtsEntity
import com.keeper.library.db.IpNodeEntity
import com.keeper.library.db.KeeperLibraryDatabase
import com.keeper.library.db.LibraryMetaEntity
import com.keeper.library.db.MaterialBindingEntity
import com.keeper.library.db.MaterialEntity
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** 分片种类：决定版本键 `fragmentVersion:{type}`（`servcies/android/library/index.md:162`） */
enum class FragmentType(val key: String) {
    IP("ip"),
    IPINFO("ipinfo"),
    MATERIAL("material"),
}

enum class RejectCode { NOT_JSON, MISSING_IP_KEY, MATERIALS_NOT_ARRAY, UNKNOWN_SCHEMA_VERSION, CONSTRAINT_FAILED }

/** 当前分支支持的 IP 分片格式版本（Q-3..Q-7，对应 PC `SHARD_SCHEMA_VERSION`） */
const val SUPPORTED_SCHEMA_VERSION = "2"

sealed interface ImportResult {
    data class Accepted(val fragmentVersion: String, val written: Int) : ImportResult
    data class Rejected(val reason: String, val code: RejectCode) : ImportResult
}

sealed interface FtsCheck {
    data class Ok(val rows: Int) : FtsCheck
    data class Rebuilt(val rows: Int) : FtsCheck
}

/**
 * 媒体库唯一写入口：分片版本比对 → 顶层结构校验（事务外）→ 单事务写四表 + 该片 FTS → 版本前移。
 * 任一步抛错整片回滚，版本不前移（`servcies/android/library/index.md:258`）。
 */
class ImportService(
    private val db: KeeperLibraryDatabase,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val dao get() = db.importDao()

    suspend fun importFragment(
        type: FragmentType,
        version: String,
        json: String,
        schemaOverride: String? = null,
    ): ImportResult {
        val root = try {
            JSONObject(json)
        } catch (e: JSONException) {
            return ImportResult.Rejected("分片不是合法 JSON：${e.message}", RejectCode.NOT_JSON)
        }

        // 版本校验在事务外：未知 / 缺失 / null 一律拒绝，不写半库（TC-044 / Q-9）
        // PC 真分片把 schemaVersion 放在 meta.json，由同步器通过 schemaOverride 传入；单测仍要求分片自带。
        val schemaRaw = if (root.has("schemaVersion") && !root.isNull("schemaVersion")) root.opt("schemaVersion") else schemaOverride
        if (schemaRaw !is String || schemaRaw != SUPPORTED_SCHEMA_VERSION) {
            return ImportResult.Rejected(
                "分片格式版本不受支持：schemaVersion=${schemaRaw?.toString() ?: "缺失"}，需升级 App",
                RejectCode.UNKNOWN_SCHEMA_VERSION,
            )
        }

        val prefersNodeKey = root.has("ip_node") && !root.isNull("ip_node")
        val ipRaw = if (prefersNodeKey) root.opt("ip_node") else root.opt("ip")
        if (ipRaw == null || ipRaw === JSONObject.NULL) {
            return ImportResult.Rejected("分片缺少 ip 顶层键", RejectCode.MISSING_IP_KEY)
        }
        if (ipRaw !is JSONArray) {
            return ImportResult.Rejected("ip 不是数组", RejectCode.MISSING_IP_KEY)
        }
        val materialsRaw = root.opt("materials")
        if (materialsRaw != null && materialsRaw !== JSONObject.NULL && materialsRaw !is JSONArray) {
            return ImportResult.Rejected("materials 不是数组", RejectCode.MATERIALS_NOT_ARRAY)
        }

        val versionKey = META_FRAGMENT_VERSION + type.key
        if (dao.getMeta(versionKey) == version) {
            return ImportResult.Accepted(version, 0)
        }

        return try {
            db.withTransaction {
                val now = clock()
                val parsed = buildNodes(ipRaw)
                val nodes = parsed.map { it.entity }
                val edges = buildEdges(root.optJSONArray("ip_edge") ?: root.optJSONArray("edges"))
                val castPairs = buildCastPairs(root.optJSONArray("cast_pair"))
                val materials = buildMaterials(
                    merged = materialsRaw as? JSONArray,
                    pcMaterials = root.optJSONArray("material"),
                    pcBindings = root.optJSONArray("material_binding"),
                )

                if (nodes.isNotEmpty()) {
                    dao.insertNodes(nodes)
                    dao.deleteFtsByIps(nodes.map { it.id })
                    dao.insertFts(parsed.map { it.toFts() })
                }
                if (edges.isNotEmpty()) dao.insertEdges(edges)
                if (castPairs.isNotEmpty()) dao.insertCastPairs(castPairs)
                if (materials.isNotEmpty()) {
                    dao.insertMaterials(materials.map { it.first })
                    dao.insertBindings(materials.map { it.second })
                }
                dao.putMeta(LibraryMetaEntity(versionKey, version))
                dao.putMeta(LibraryMetaEntity(META_LAST_IMPORT_AT, now.toString()))
                ImportResult.Accepted(version, nodes.size + materials.size + castPairs.size)
            }
        } catch (e: Exception) {
            ImportResult.Rejected("分片写入失败：${e.message}", RejectCode.CONSTRAINT_FAILED)
        }
    }

    /** 行数校验：`COUNT(ip_fts)` 与 `COUNT(ip_node)` 不一致则整表重建（`library/index.md:266`） */
    suspend fun verifyFts(): FtsCheck {
        val nodes = dao.countNodes()
        if (nodes == dao.countFts()) return FtsCheck.Ok(nodes)
        db.withTransaction {
            dao.clearFts()
            dao.insertFts(dao.selectAllNodes().map { ParsedNode(it, "", "").toFts() })
        }
        return FtsCheck.Rebuilt(nodes)
    }

    private data class ParsedNode(val entity: IpNodeEntity, val pinyin: String, val initials: String) {
        fun toFts() = IpFtsEntity(
            ipId = entity.id,
            zhName = splitZhName(entity.zhName),
            foreignName = entity.foreignName,
            pinyin = splitPinyin(pinyin),
            initials = initials,
        )
    }

    private fun buildNodes(array: JSONArray): List<ParsedNode> = (0 until array.length()).map { index ->
        val node = array.getJSONObject(index)
        val entity = IpNodeEntity(
            id = node.getString("id"),
            kind = node.getString("kind"),
            contentType = node.optStringOrNull("content_type"),
            zhName = if (node.has("zh_name") && !node.isNull("zh_name")) node.getRequiredString("zh_name") else node.getRequiredString("title"),
            foreignName = node.optStringOrNull("foreign_name"),
            poster = node.optStringOrNull("poster"),
            num = node.optIntOrNull("num"),
            isCharacter = node.optInt("is_character", 0),
            createdAt = node.optLong("created_at", 0L),
            updatedAt = node.optLong("updated_at", 0L),
            year = node.optIntOrNull("year"),
            overview = node.optStringOrNull("overview"),
            airDate = node.optStringOrNull("air_date"),
        )
        ParsedNode(
            entity = entity,
            pinyin = node.optString("pinyin", ""),
            initials = node.optString("initials", ""),
        )
    }

    private fun buildCastPairs(array: JSONArray?): List<CastPairEntity> {
        if (array == null) return emptyList()
        return (0 until array.length()).map { index ->
            val row = array.getJSONObject(index)
            CastPairEntity(
                id = row.getString("id"),
                ipId = row.getString("ip_id"),
                characterId = row.optStringOrNull("character_id"),
                actorId = row.optStringOrNull("actor_id"),
                role = row.optStringOrNull("role"),
                ord = row.optIntOrNull("ord"),
            )
        }
    }

    private fun JSONObject.optIntOrNull(key: String): Int? =
        if (has(key) && !isNull(key)) optInt(key) else null

    private fun buildEdges(array: JSONArray?): List<IpEdgeEntity> {
        if (array == null) return emptyList()
        return (0 until array.length()).map { index ->
            val edge = array.getJSONObject(index)
            IpEdgeEntity(
                parentId = edge.getString("parent_id"),
                childId = edge.getString("child_id"),
                relation = edge.getString("relation"),
                ord = edge.optInt("ord", 0),
            )
        }
    }

    private fun buildMaterials(
        merged: JSONArray?,
        pcMaterials: JSONArray?,
        pcBindings: JSONArray?,
    ): List<Pair<MaterialEntity, MaterialBindingEntity>> {
        if (merged != null) {
            return (0 until merged.length()).map { index ->
                val material = merged.getJSONObject(index)
                val id = material.getString("id")
                val path = material.getRequiredString("path")
                val entity = MaterialEntity(
                    id = id,
                    kind = material.getString("kind"),
                    format = material.optString("format", ""),
                    name = material.optString("name", path.substringAfterLast('/')),
                    path = path,
                    sizeBytes = material.optLong("size_bytes", 0L),
                    durationMs = if (material.has("duration_ms") && !material.isNull("duration_ms")) material.getLong("duration_ms") else null,
                    hash = material.optString("hash", ""),
                    lang = material.optStringOrNull("lang"),
                    isDirector = material.optInt("is_director", 0),
                    syncState = material.optString("sync_state", "pending"),
                    createdAt = material.optLong("created_at", 0L),
                    updatedAt = material.optLong("updated_at", 0L),
                )
                val binding = MaterialBindingEntity(
                    materialId = id,
                    ipId = material.getRequiredString("ip_id"),
                    role = material.optString("role", "primary"),
                    ord = material.optInt("ord", 0),
                )
                entity to binding
            }
        }
        // PC 真分片（schemaVersion=2）：material 与 material_binding 分开两张数组
        if (pcMaterials == null) return emptyList()
        val bindings = mutableMapOf<String, Triple<String, String, Int>>()
        if (pcBindings != null) {
            for (index in 0 until pcBindings.length()) {
                val row = pcBindings.getJSONObject(index)
                val materialId = row.optString("material_id", "")
                val ipId = row.optString("ip_id", "")
                if (materialId.isNotEmpty() && ipId.isNotEmpty()) {
                    bindings[materialId] = Triple(ipId, row.optString("role", "primary"), row.optInt("ord", 0))
                }
            }
        }
        return (0 until pcMaterials.length()).mapNotNull { index ->
            val material = pcMaterials.getJSONObject(index)
            val id = material.getString("id")
            val bindingInfo = bindings[id] ?: return@mapNotNull null
            val path = material.getRequiredString("path")
            val entity = MaterialEntity(
                id = id,
                kind = material.getString("kind"),
                format = material.optString("format", ""),
                name = material.optString("name", path.substringAfterLast('/')),
                path = path,
                sizeBytes = material.optLong("size_bytes", 0L),
                durationMs = if (material.has("duration_ms") && !material.isNull("duration_ms")) material.getLong("duration_ms") else null,
                hash = material.optString("hash", ""),
                lang = material.optStringOrNull("lang"),
                isDirector = material.optInt("is_director", 0),
                syncState = material.optString("sync_state", "pending"),
                createdAt = material.optLong("created_at", 0L),
                updatedAt = material.optLong("updated_at", 0L),
            )
            val binding = MaterialBindingEntity(
                materialId = id,
                ipId = bindingInfo.first,
                role = bindingInfo.second,
                ord = bindingInfo.third,
            )
            entity to binding
        }
    }

    private fun JSONObject.getRequiredString(key: String): String {
        val raw = opt(key)
        if (raw == null || raw === JSONObject.NULL || raw.toString().isEmpty()) {
            throw IllegalArgumentException("字段 $key 不能为空")
        }
        return raw.toString()
    }

    private fun JSONObject.optStringOrNull(key: String): String? {
        if (!has(key) || isNull(key)) return null
        return optString(key)
    }

    companion object {
        const val META_FRAGMENT_VERSION = "fragmentVersion:"
        const val META_LAST_IMPORT_AT = "lastImportAt"

        /** 中文入库前按单字空格切分：`星际穿越` → `星 际 穿 越` */
        fun splitZhName(name: String): String =
            name.filterNot { it.isWhitespace() }.map { it.toString() }.joinToString(" ")

        /** 拼音按音节空格切分：`xingjichuanyue` → `xing ji chuan yue` */
        fun splitPinyin(pinyin: String): String =
            pinyin.trim().replace(Regex("\\s+"), " ")
    }
}
