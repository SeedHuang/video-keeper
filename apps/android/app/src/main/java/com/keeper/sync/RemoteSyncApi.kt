package com.keeper.sync

import com.keeper.net.RemoteClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class RemoteFile(
    val path: String,
    val size: Long,
    val mtime: Long,
    val kind: String,
)

data class RemoteManifest(val dataVersion: Int, val items: List<RemoteFile>)

data class LibraryShardMeta(
    val schemaVersion: String,
    val dataVersion: Int,
    val shards: List<Pair<String, String>>, // key -> 文件名
    val updatedAt: Long,
)

data class DeletionEvent(val path: String, val deletedAt: Long, val sizeBytes: Long)
data class DeletionPage(val items: List<DeletionEvent>, val cursor: Long)

sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>
    data class HttpError(val status: Int, val code: String, val message: String) : ApiResult<Nothing>
    data class NetworkError(val message: String) : ApiResult<Nothing>
}

sealed interface DownloadOutcome {
    data class Completed(val bytesOnDisk: Long) : DownloadOutcome
    data class Paused(val offset: Long, val message: String) : DownloadOutcome
    data class Canceled(val offset: Long) : DownloadOutcome
    data class Failed(val message: String, val notFound: Boolean = false) : DownloadOutcome
}

sealed interface UploadOutcome {
    data class Completed(val size: Long) : UploadOutcome
    data class Paused(val offset: Long, val message: String) : UploadOutcome
    data class Canceled(val offset: Long) : UploadOutcome
    data object Rejected : UploadOutcome
    data class Failed(val message: String) : UploadOutcome
}

/** P4 同步 HTTP 客户端：清单、分片、媒体 Range 下载与拒绝/删除/排除/进度接口。 */
class RemoteSyncApi(
    private val client: RemoteClient,
    baseUrl: String,
    private val token: String,
) {
    private val base: String = client.normalizeBase(baseUrl)

    companion object {
        const val UPLOAD_CHUNK = 512 * 1024
    }

    fun health(): ApiResult<String> = get("/api/health", timeoutMs = 5_000)

    fun fetchManifest(): ApiResult<RemoteManifest> {
        return when (val res = get("/sync/manifest")) {
            is ApiResult.Ok -> {
                val json = client.parseJson(res.value)
                    ?: return ApiResult.NetworkError("清单不是合法 JSON")
                val items = mutableListOf<RemoteFile>()
                val array = json.optJSONArray("items") ?: JSONArray()
                for (i in 0 until array.length()) {
                    val row = array.optJSONObject(i) ?: continue
                    val path = row.optString("path", "")
                    if (path.isEmpty()) continue
                    items += RemoteFile(
                        path = path,
                        size = row.optLong("size", 0L),
                        mtime = row.optLong("mtime", 0L),
                        kind = row.optString("kind", ""),
                    )
                }
                ApiResult.Ok(RemoteManifest(json.optInt("dataVersion", 0), items))
            }
            is ApiResult.HttpError -> res
            is ApiResult.NetworkError -> res
        }
    }

    fun fetchLibraryMeta(): ApiResult<LibraryShardMeta?> {
        return when (val res = get("/sync/library/meta")) {
            is ApiResult.Ok -> {
                if (res.value.isBlank()) return ApiResult.Ok(null)
                val json = client.parseJson(res.value) ?: return ApiResult.Ok(null)
                val shardsObj = json.optJSONObject("shards") ?: JSONObject()
                val shards = mutableListOf<Pair<String, String>>()
                val keys = shardsObj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    val array = shardsObj.optJSONArray(key)
                    if (array != null) {
                        for (i in 0 until array.length()) {
                            val name = array.optString(i, "")
                            if (name.isNotEmpty()) shards += key to name
                        }
                    } else {
                        val name = shardsObj.optString(key, "")
                        if (name.isNotEmpty()) shards += key to name
                    }
                }
                ApiResult.Ok(
                    LibraryShardMeta(
                        schemaVersion = json.optString("schemaVersion", ""),
                        dataVersion = json.optInt("dataVersion", 0),
                        shards = shards,
                        updatedAt = json.optLong("updatedAt", 0L),
                    ),
                )
            }
            is ApiResult.HttpError -> if (res.status == 404) ApiResult.Ok(null) else res
            is ApiResult.NetworkError -> res
        }
    }

    fun fetchShard(name: String): ApiResult<String> {
        val encoded = URLEncoder.encode(name, "UTF-8").replace("+", "%20")
        return get("/sync/library/shard?name=$encoded", timeoutMs = 60_000)
    }

    fun fetchRejected(): ApiResult<List<String>> {
        return when (val res = get("/sync/rejected")) {
            is ApiResult.Ok -> {
                val json = client.parseJson(res.value)
                val list = mutableListOf<String>()
                val array = json?.optJSONArray("items") ?: JSONArray()
                for (i in 0 until array.length()) {
                    val path = array.optJSONObject(i)?.optString("path", "").orEmpty()
                    if (path.isNotEmpty()) list += path
                }
                ApiResult.Ok(list)
            }
            is ApiResult.HttpError -> res
            is ApiResult.NetworkError -> res
        }
    }

    fun fetchDeletions(since: Long): ApiResult<DeletionPage> {
        return when (val res = get("/sync/deletions?since=$since")) {
            is ApiResult.Ok -> {
                val json = client.parseJson(res.value) ?: return ApiResult.NetworkError("删除事件不是合法 JSON")
                val items = mutableListOf<DeletionEvent>()
                val array = json.optJSONArray("items") ?: JSONArray()
                for (i in 0 until array.length()) {
                    val row = array.optJSONObject(i) ?: continue
                    val path = row.optString("path", "")
                    if (path.isNotEmpty()) {
                        items += DeletionEvent(path, row.optLong("deletedAt", 0L), row.optLong("sizeBytes", 0L))
                    }
                }
                ApiResult.Ok(DeletionPage(items, json.optLong("cursor", since)))
            }
            is ApiResult.HttpError -> res
            is ApiResult.NetworkError -> res
        }
    }

    fun deleteRejected(path: String): ApiResult<Unit> {
        val encoded = URLEncoder.encode(path, "UTF-8").replace("+", "%20")
        return when (val res = requestText("DELETE", "/sync/rejected?path=$encoded")) {
            is ApiResult.Ok -> ApiResult.Ok(Unit)
            is ApiResult.HttpError -> res
            is ApiResult.NetworkError -> res
        }
    }

    fun postExclude(items: List<Pair<String, Boolean>>, now: Long): ApiResult<Unit> {
        val array = JSONArray()
        for ((path, excluded) in items) {
            array.put(
                JSONObject()
                    .put("path", path)
                    .put("excluded", excluded)
                    .put("updatedAt", now)
                    .put("scope", "phone"),
            )
        }
        val body = JSONObject().put("items", array).toString()
        return when (val res = requestText("POST", "/sync/exclude", body)) {
            is ApiResult.Ok -> ApiResult.Ok(Unit)
            is ApiResult.HttpError -> res
            is ApiResult.NetworkError -> res
        }
    }

    fun postProgress(items: List<JSONObject>): ApiResult<Unit> {
        val body = JSONObject().put("items", JSONArray(items)).toString()
        return when (val res = requestText("POST", "/sync/progress", body)) {
            is ApiResult.Ok -> ApiResult.Ok(Unit)
            is ApiResult.HttpError -> res
            is ApiResult.NetworkError -> res
        }
    }

    /**
     * 从 `offset` 起下载到 `partFile`（追加）。
     * 断网 / 用户暂停返回 Paused 并带已落盘 offset；HTTP 错误返回 Failed。
     */
    fun downloadMedia(
        path: String,
        partFile: File,
        offset: Long,
        shouldPause: () -> Boolean,
        onBytes: (Long) -> Unit,
        shouldCancel: () -> Boolean = { false },
    ): DownloadOutcome {
        var conn: HttpURLConnection? = null
        val encoded = URLEncoder.encode(path, "UTF-8").replace("+", "%20")
        val startedAt = System.currentTimeMillis()
        var written = offset
        try {
            conn = (URL("$base/sync/file?path=$encoded").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10_000
                readTimeout = 30_000
                setRequestProperty("x-keeper-token", token)
                if (offset > 0) setRequestProperty("Range", "bytes=$offset-")
            }
            val status = conn.responseCode
            if (status == 401) return DownloadOutcome.Failed("会话已失效，请重新登录")
            if (status == 404) return DownloadOutcome.Failed("电脑上已不存在该文件", notFound = true)
            if (status == 416) {
                // 区间越界：本地 .part 可能已坏，从 0 重下
                partFile.delete()
                return DownloadOutcome.Failed("断点越界，已清掉临时文件待重试")
            }
            if (status != 200 && status != 206) {
                return DownloadOutcome.Failed("下载失败（HTTP $status）")
            }
            if (offset > 0 && status == 200) {
                // 服务端未按 Range 返回：为避免拼接错乱，从 0 重写
                written = 0
                partFile.delete()
            }
            partFile.parentFile?.mkdirs()
            val append = written > 0 && partFile.exists()
            conn.inputStream.use { input ->
                FileOutputStream(partFile, append).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var lastNotify = 0L
                    while (true) {
                        if (shouldCancel()) {
                            output.flush()
                            return DownloadOutcome.Canceled(written)
                        }
                        if (shouldPause()) {
                            output.flush()
                            return DownloadOutcome.Paused(written, "已暂停，点击继续从断点续传")
                        }
                        val read = input.read(buffer)
                        if (read < 0) break
                        if (read == 0) continue
                        output.write(buffer, 0, read)
                        written += read
                        val now = System.currentTimeMillis()
                        if (now - lastNotify >= 200 || now - startedAt < 100) {
                            onBytes(written)
                            lastNotify = now
                        }
                    }
                    output.flush()
                }
            }
            onBytes(written)
            return DownloadOutcome.Completed(written)
        } catch (e: Exception) {
            val message = when (e) {
                is java.net.SocketTimeoutException -> "网络超时，已保存断点"
                is IOException -> "网络已断开，已保存断点"
                else -> e.message ?: "下载失败"
            }
            return DownloadOutcome.Paused(written, message)
        } finally {
            conn?.disconnect()
        }
    }

    // ---------------------------------------------------------------- 上行（PUT /sync/file + POST /sync/commit）

    private sealed interface ChunkResult {
        data class Ok(val received: Long) : ChunkResult
        data class Offset(val expected: Long) : ChunkResult
        data object Rejected : ChunkResult
        data class Failed(val message: String, val retryable: Boolean) : ChunkResult
    }

    private fun uploadChunk(path: String, offset: Long, data: ByteArray): ChunkResult {
        val encoded = URLEncoder.encode(path, "UTF-8").replace("+", "%20")
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$base/sync/file?path=$encoded&offset=$offset").openConnection() as HttpURLConnection).apply {
                requestMethod = "PUT"
                doOutput = true
                connectTimeout = 10_000
                readTimeout = 30_000
                setRequestProperty("x-keeper-token", token)
                setRequestProperty("Content-Type", "application/octet-stream")
                setRequestProperty("Content-Length", data.size.toString())
            }
            conn.outputStream.use { it.write(data) }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val json = client.parseJson(text)
            when {
                status == 200 -> ChunkResult.Ok(json?.optLong("received", offset + data.size) ?: (offset + data.size))
                status == 409 && json?.optString("error", "") == "E_OFFSET" ->
                    ChunkResult.Offset(json.optLong("expected", 0L))
                status == 409 && json?.optString("error", "") == "E_REJECTED" -> ChunkResult.Rejected
                status == 401 -> ChunkResult.Failed("会话已失效，请重新登录", false)
                else -> ChunkResult.Failed(json?.optString("message", "").orEmpty().ifEmpty { "上传失败（HTTP $status）" }, false)
            }
        } catch (e: Exception) {
            ChunkResult.Failed(if (e is IOException) "网络已断开：${e.message ?: "上传中断"}" else (e.message ?: "上传失败"), true)
        } finally {
            conn?.disconnect()
        }
    }

    /**
     * 上行单个文件：512 KiB 分块 PUT（offset 以 PC 已落盘长度为准）→ POST /sync/commit 整文件 SHA-256 回执。
     * 断网 / 暂停返回 Paused 并带已传 offset；被拒收返回 Rejected。
     */
    fun uploadFile(
        path: String,
        file: File,
        shouldPause: () -> Boolean,
        shouldCancel: () -> Boolean = { false },
        onBytes: (Long) -> Unit,
    ): UploadOutcome {
        if (!file.exists() || !file.isFile) return UploadOutcome.Failed("本地文件不存在")
        val total = file.length()
        val hash = try {
            sha256Hex(file)
        } catch (e: Exception) {
            return UploadOutcome.Failed("计算校验失败：${e.message ?: "读取失败"}")
        }
        var offset = 0L
        try {
            java.io.RandomAccessFile(file, "r").use { raf ->
                val buffer = ByteArray(UPLOAD_CHUNK)
                while (offset < total) {
                    if (shouldCancel()) return UploadOutcome.Canceled(offset)
                    if (shouldPause()) return UploadOutcome.Paused(offset, "已暂停，点击继续断点续传")
                    raf.seek(offset)
                    val toRead = minOf(UPLOAD_CHUNK.toLong(), total - offset).toInt()
                    val read = raf.read(buffer, 0, toRead)
                    if (read <= 0) break
                    when (val res = uploadChunk(path, offset, buffer.copyOf(read))) {
                        is ChunkResult.Ok -> {
                            offset = res.received.coerceAtMost(total)
                            onBytes(offset)
                        }
                        is ChunkResult.Offset -> {
                            offset = res.expected.coerceAtLeast(0L).coerceAtMost(total)
                        }
                        ChunkResult.Rejected -> return UploadOutcome.Rejected
                        is ChunkResult.Failed -> {
                            return if (res.retryable) UploadOutcome.Paused(offset, res.message)
                            else UploadOutcome.Failed(res.message)
                        }
                    }
                }
            }
            if (shouldCancel()) return UploadOutcome.Canceled(offset)
            val body = JSONObject().put("path", path).put("hash", hash).toString()
            return when (val res = requestText("POST", "/sync/commit", body)) {
                is ApiResult.Ok -> UploadOutcome.Completed(total)
                is ApiResult.HttpError -> when (res.code) {
                    "E_REJECTED" -> UploadOutcome.Rejected
                    "E_HASH_MISMATCH" -> UploadOutcome.Failed("校验失败：整文件 hash 不符")
                    else -> UploadOutcome.Failed(res.message)
                }
                is ApiResult.NetworkError -> UploadOutcome.Paused(offset, res.message)
            }
        } catch (e: Exception) {
            return UploadOutcome.Paused(offset, "上传失败：${e.message ?: e.javaClass.simpleName}")
        }
    }

    private fun sha256Hex(file: File): String {
        val md = java.security.MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun get(path: String, timeoutMs: Int = 30_000): ApiResult<String> {
        return requestText("GET", path, readTimeoutMs = timeoutMs)
    }

    private fun requestText(
        method: String,
        path: String,
        body: String? = null,
        readTimeoutMs: Int = 30_000,
    ): ApiResult<String> {
        return try {
            val res = client.request(
                method = method,
                base = base,
                path = path,
                body = body,
                token = token,
                readTimeoutMs = readTimeoutMs,
            )
            if (res.status in 200..299) return ApiResult.Ok(res.body)
            val json = client.parseJson(res.body)
            ApiResult.HttpError(
                res.status,
                json?.optString("error", "").orEmpty().ifEmpty { "HTTP_${res.status}" },
                json?.optString("message", "").orEmpty().ifEmpty { "请求失败（HTTP ${res.status}）" },
            )
        } catch (e: Exception) {
            ApiResult.NetworkError(e.message ?: "网络连接失败")
        }
    }
}
