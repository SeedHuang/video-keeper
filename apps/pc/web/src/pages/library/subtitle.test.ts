import { describe, expect, it } from 'vitest'
import { assToVtt, decodeSubtitleBytes, srtToVtt, subtitleExtOf, subtitleLabel, subtitleLangOf, subtitleSrcLang, toVtt } from './subtitle'

describe('字幕转 WebVTT', () => {
  it('SRT 转 VTT：补齐 WEBVTT 头并把时间戳逗号改成点', () => {
    const vtt = srtToVtt('1\r\n00:00:01,500 --> 00:00:03,250\r\n幻视任务\r\n\r\n2\r\n0:00:04,000 --> 0:00:05,000\r\n第二句\r\n')
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true)
    expect(vtt).toContain('00:00:01.500 --> 00:00:03.250')
    expect(vtt).toContain('00:00:04.000 --> 00:00:05.000')
    expect(vtt).toContain('幻视任务')
  })

  it('ASS 转 VTT：按 Format 解析 Dialogue，去除特效标签并处理 \\N 换行', () => {
    const ass = `[Script Info]\nTitle: test\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.25,Default,,0,0,0,,{\\pos(1,2)}第一句\\N第二行\nComment: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,不应出现\nDialogue: 0,0:00:06.00,0:00:07.10,Default,,0,0,0,,{\\i1}斜体{\\i0}\n`
    const vtt = assToVtt(ass)
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true)
    expect(vtt).toContain('00:00:01.500 --> 00:00:03.250\n第一句\n第二行')
    expect(vtt).toContain('00:00:06.000 --> 00:00:07.100\n斜体')
    expect(vtt).not.toContain('不应出现')
    expect(vtt).not.toContain('pos(')
  })

  it('按扩展名/内容选择转换方式；VTT 保持原样', () => {
    expect(toVtt('a.srt', '1\n00:00:01,000 --> 00:00:02,000\nhi\n')).toContain('WEBVTT')
    expect(toVtt('a.ass', '[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,hi\n')).toContain(
      '00:00:01.000 --> 00:00:02.000',
    )
    expect(toVtt('a.vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhi\n')).toContain('WEBVTT')
    expect(subtitleExtOf('media/subtitles/ip/chs.ass')).toBe('ass')
    expect(subtitleExtOf('media/video/a.mp4')).toBe('')
  })

  it('编码识别：UTF-8 正常、GB18030 回退', () => {
    const utf8 = new TextEncoder().encode('简体字幕').buffer
    expect(decodeSubtitleBytes(utf8)).toBe('简体字幕')
    // GBK/GB18030 的「中文」：0xD6 0xD0 0xCE 0xC4
    const gbk = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]).buffer
    expect(decodeSubtitleBytes(gbk)).toBe('中文')
  })

  it('语言标签与 srcLang 映射', () => {
    expect(subtitleLabel('chs')).toBe('简体中文')
    expect(subtitleLabel('cht')).toBe('繁体中文')
    expect(subtitleSrcLang('chs')).toBe('zh-CN')
    expect(subtitleLangOf('', 'media/subtitles/ip/chs.ass')).toBe('chs')
    expect(subtitleLangOf('en', 'media/subtitles/ip/unknown.srt')).toBe('en')
  })
})
