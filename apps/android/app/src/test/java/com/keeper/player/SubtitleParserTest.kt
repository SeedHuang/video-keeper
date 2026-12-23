package com.keeper.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.Charset

/**
 * B3 字幕验收：TC-B3-07（SRT / VTT 一致）、TC-B3-08（ASS 纯文本降级）、TC-B3-09（BOM / GBK / 坏字幕）。
 * 判据来源 `docs/prds/20261224070147-p6-android-playback-browse/testcase.md:1050-1105`。
 */
class SubtitleParserTest {

    private val srt = """
        1
        00:00:01,000 --> 00:00:04,000
        你好，世界

        2
        00:00:05,000 --> 00:00:07,000
        第二句
    """.trimIndent()

    private val vtt = """
        WEBVTT

        00:01.000 --> 00:04.000
        你好，世界

        00:05.000 --> 00:07.000
        第二句
    """.trimIndent()

    private val ass = """
        [Script Info]
        Title: 中文测试

        [V4+ Styles]
        Format: Name, Fontname
        Style: Default,Arial

        [Events]
        Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
        Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,{\an8}{\pos(10,20)}你好世界
        Dialogue: 0,0:00:05.50,0:00:07.00,Default,,0,0,0,,第二句\N换行
    """.trimIndent()

    // TC-B3-07 SRT / VTT 时间轴与文本一致
    @Test
    fun tc_b3_07_srtAndVttAgree() {
        val parsedSrt = SubtitleParser.parse(srt.toByteArray(Charsets.UTF_8), "a.srt")
        val parsedVtt = SubtitleParser.parse(vtt.toByteArray(Charsets.UTF_8), "a.vtt")

        assertTrue(parsedSrt is SubtitleParseResult.Parsed)
        assertTrue(parsedVtt is SubtitleParseResult.Parsed)
        val srtCues = (parsedSrt as SubtitleParseResult.Parsed).cues
        val vttCues = (parsedVtt as SubtitleParseResult.Parsed).cues
        assertEquals(SubtitleFormat.SRT, parsedSrt.format)
        assertEquals(SubtitleFormat.VTT, parsedVtt.format)
        assertEquals("条数一致", srtCues.size, vttCues.size)
        assertEquals("起止毫秒一致", srtCues.map { it.startMs to it.endMs }, vttCues.map { it.startMs to it.endMs })
        assertEquals("文本一致", srtCues.map { it.text }, vttCues.map { it.text })
        assertEquals("你好，世界", srtCues.first().text)

        val cue = SubtitleParser.cueAt(srtCues, 2_000L)
        assertEquals("你好，世界", cue?.text)
        assertEquals(null, SubtitleParser.cueAt(srtCues, 4_500L))
    }

    // TC-B3-08 ASS 只做纯文本降级：剥 {…} 标记、按 Dialogue 取文本
    @Test
    fun tc_b3_08_assPlainTextDowngrade() {
        val parsed = SubtitleParser.parse(ass.toByteArray(Charsets.UTF_8), "a.ass")

        assertTrue("ASS 必须降级显示，不得整份拒绝", parsed is SubtitleParseResult.Parsed)
        val result = parsed as SubtitleParseResult.Parsed
        assertEquals(SubtitleFormat.ASS, result.format)
        assertEquals(2, result.cues.size)
        assertEquals("你好世界", result.cues.first().text)
        assertEquals("剥掉标记后不留原始标记", -1, result.cues.first().text.indexOf('{'))
        assertEquals(-1, result.cues.first().text.indexOf("\\pos"))
        assertEquals("1.0s 起", 1_000L, result.cues.first().startMs)
        assertEquals("第二句换行", "第二句\n换行", result.cues[1].text)
        assertEquals(5_500L, result.cues[1].startMs)
    }

    // TC-B3-09 BOM 与 GBK 正常、坏字幕给「字幕无法解析」不崩
    @Test
    fun tc_b3_09_bomGbkAndJunk() {
        val bomBytes = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + srt.toByteArray(Charsets.UTF_8)
        val bomResult = SubtitleParser.parse(bomBytes, "bom.srt")
        assertTrue(bomResult is SubtitleParseResult.Parsed)
        assertEquals("你好，世界", (bomResult as SubtitleParseResult.Parsed).cues.first().text)

        val gbkResult = SubtitleParser.parse(srt.toByteArray(Charset.forName("GBK")), "gbk.srt")
        assertTrue(gbkResult is SubtitleParseResult.Parsed)
        assertEquals("GBK 兜底后中文不乱码", "你好，世界", (gbkResult as SubtitleParseResult.Parsed).cues.first().text)

        val junk = ByteArray(256) { index -> ((index * 37 + 11) % 251).toByte() }
        val failed = SubtitleParser.parse(junk, "junk.srt")
        assertTrue("坏字幕给 Failed 而不是抛异常", failed is SubtitleParseResult.Failed)
        val message = (failed as SubtitleParseResult.Failed).message
        assertTrue("文案含「字幕」", message.contains("字幕"))
        assertTrue("文案含「解析」", message.contains("解析"))

        val empty = SubtitleParser.parse(ByteArray(0), "empty.srt")
        assertTrue(empty is SubtitleParseResult.Failed)
    }
}
