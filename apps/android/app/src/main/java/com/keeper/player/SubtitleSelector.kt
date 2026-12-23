package com.keeper.player

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction

/** 一条字幕：起止毫秒 + 纯文本（ASS 的样式标记已剥掉） */
data class SubtitleCue(val startMs: Long, val endMs: Long, val text: String)

enum class SubtitleFormat { SRT, VTT, ASS }

sealed interface SubtitleParseResult {
    data class Parsed(val format: SubtitleFormat, val cues: List<SubtitleCue>) : SubtitleParseResult
    data class Failed(val message: String = SubtitleParser.FAILED_MESSAGE) : SubtitleParseResult
}

/**
 * 字幕解析：编码走 BOM → UTF-8 严格 → GBK 兜底，全失败给「字幕无法解析」且视频继续播。
 * SRT / VTT 完整解析时间轴；ASS 只做纯文本降级（剥 `{...}`、按 `Dialogue` 行取文本），
 * 不引第三方渲染库、不渲染特效（Q-3）。
 */
object SubtitleParser {

    const val FAILED_MESSAGE = "字幕无法解析"

    private val TAG_BLOCK = Regex("\\{[^}]*}")
    private val TIMELINE = Regex("(\\S+)\\s*-->\\s*(\\S+)")
    private val SUBTITLE_CLOCK = Regex("^(\\d+):(\\d{1,2}):(\\d{1,2})\\.(\\d{1,3})$")

    fun parse(bytes: ByteArray, fileName: String): SubtitleParseResult {
        if (bytes.isEmpty()) return SubtitleParseResult.Failed()
        val text = decode(bytes) ?: return SubtitleParseResult.Failed()
        val format = detectFormat(text, fileName)
        val cues = when (format) {
            SubtitleFormat.ASS -> parseAss(text)
            else -> parseTimed(text)
        }
        return if (cues.isEmpty()) SubtitleParseResult.Failed() else SubtitleParseResult.Parsed(format, cues)
    }

    /** 按播放位置取当前该显示的一条，没有就返回 null（画面不加字幕） */
    fun cueAt(cues: List<SubtitleCue>, positionMs: Long): SubtitleCue? =
        cues.firstOrNull { positionMs >= it.startMs && positionMs < it.endMs }

    /** BOM 优先；无 BOM 时 UTF-8 严格解码，任一非法字节回退 GBK */
    private fun decode(bytes: ByteArray): String? {
        if (bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()) {
            return String(bytes, 3, bytes.size - 3, Charsets.UTF_8)
        }
        if (bytes.size >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE)
        }
        if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
        }
        val strict = try {
            Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes))
                .toString()
        } catch (_: CharacterCodingException) {
            null
        }
        if (strict != null) return strict
        return try {
            String(bytes, Charset.forName("GBK"))
        } catch (_: Exception) {
            null
        }
    }

    private fun detectFormat(text: String, fileName: String): SubtitleFormat {
        val lower = fileName.lowercase()
        return when {
            lower.endsWith(".ass") || lower.endsWith(".ssa") -> SubtitleFormat.ASS
            lower.endsWith(".vtt") || text.trimStart().startsWith("WEBVTT") -> SubtitleFormat.VTT
            text.contains("[Events]") && text.contains("Dialogue:") -> SubtitleFormat.ASS
            else -> SubtitleFormat.SRT
        }
    }

    /** SRT 与 VTT 共用：`起点 --> 终点` 下一行起是文本，空行分段 */
    private fun parseTimed(text: String): List<SubtitleCue> {
        val lines = text.replace("\r\n", "\n").replace('\r', '\n').split('\n')
        val cues = mutableListOf<SubtitleCue>()
        var index = 0
        while (index < lines.size) {
            val match = TIMELINE.find(lines[index])
            if (match == null) {
                index++
                continue
            }
            val start = parseTimestamp(match.groupValues[1])
            val end = parseTimestamp(match.groupValues[2])
            val body = mutableListOf<String>()
            index++
            while (index < lines.size && lines[index].isNotBlank() && TIMELINE.find(lines[index]) == null) {
                body += lines[index]
                index++
            }
            if (start != null && end != null && end > start && body.isNotEmpty()) {
                cues += SubtitleCue(start, end, body.joinToString("\n").trim())
            }
        }
        return cues
    }

    /** ASS 只取 `Dialogue` 行第 10 列文本，剥掉 `{...}` 与 `\N` */
    private fun parseAss(text: String): List<SubtitleCue> {
        val cues = mutableListOf<SubtitleCue>()
        for (line in text.replace("\r\n", "\n").split('\n')) {
            if (!line.startsWith("Dialogue:")) continue
            val fields = line.removePrefix("Dialogue:").split(',')
            if (fields.size < 10) continue
            val start = parseTimestamp(fields[1].trim())
            val end = parseTimestamp(fields[2].trim())
            if (start == null || end == null || end <= start) continue
            val body = fields.drop(9).joinToString(",")
                .replace(TAG_BLOCK, "")
                .replace("\\N", "\n")
                .replace("\\n", "\n")
                .trim()
            if (body.isNotEmpty()) cues += SubtitleCue(start, end, body)
        }
        return cues
    }

    /** 支持 `hh:mm:ss,mmm` / `hh:mm:ss.mmm` / `mm:ss.mmm` / ASS 的 `h:mm:ss.cc` */
    private fun parseTimestamp(raw: String): Long? {
        SUBTITLE_CLOCK.find(raw)?.let { match ->
            val (hour, minute, second, fraction) = match.destructured
            val millis = fraction.padEnd(3, '0').take(3).toLong()
            return hour.toLong() * 3_600_000 + minute.toLong() * 60_000 + second.toLong() * 1_000 + millis
        }
        val normalized = raw.trim()
        val parts = normalized.split(':')
        if (parts.size < 2 || parts.size > 3) return null
        val last = parts.last().replace(',', '.')
        val dot = last.indexOf('.')
        val seconds = if (dot >= 0) last.substring(0, dot) else last
        val fraction = if (dot >= 0) last.substring(dot + 1) else "0"
        val sec = seconds.toLongOrNull() ?: return null
        val millis = fraction.padEnd(3, '0').take(3).toLongOrNull() ?: return null
        val minute = parts[parts.size - 2].toLongOrNull() ?: return null
        val hour = if (parts.size == 3) parts[0].toLongOrNull() ?: return null else 0L
        return hour * 3_600_000 + minute * 60_000 + sec * 1_000 + millis
    }
}

/** 音轨 / 字幕弹层的选项：`id = null` 表示「无」（音轨）或「关闭」（字幕） */
data class TrackOption(val id: String?, val label: String)

object TrackMenus {
    const val NONE_LABEL = "无"
    const val OFF_LABEL = "关闭"

    /** 无音轨时弹层至少一项「无」，不出现空白弹层 */
    fun audioOptions(tracks: List<TrackOption>): List<TrackOption> =
        if (tracks.isEmpty()) listOf(TrackOption(null, NONE_LABEL)) else tracks

    /** 无外挂字幕时只剩「关闭」 */
    fun subtitleOptions(subtitles: List<TrackOption>): List<TrackOption> =
        listOf(TrackOption(null, OFF_LABEL)) + subtitles
}
