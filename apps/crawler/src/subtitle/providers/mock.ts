import type { SubtitleCandidate, SubtitleDetail, SubtitlePayload, SubtitleProvider, SubtitleQuery } from '../provider.ts'

/** 本地模拟字幕内容：离线验证「搜索 → 详情 → 下载 → 落盘 → 绑定」整条链路 */
export const MOCK_SUBTITLE_SRT = [
  '1',
  '00:00:01,000 --> 00:00:04,000',
  '守藏本地模拟字幕：用于离线验证字幕下载与绑定。',
  '',
  '2',
  '00:00:05,000 --> 00:00:08,000',
  '保存后可在作品详情的物料列表里看到这条字幕。',
  '',
].join('\n')

/**
 * 离线模拟字幕源：`KEEPER_SUBTITLE_MOCK=1` 时启用。
 * 任意片名都返回一条标题匹配的中文字幕候选，不访问网络、不需要真实 token。
 */
export class MockSubtitleProvider implements SubtitleProvider {
  readonly needsToken = false
  readonly limitPerMin = 60
  readonly quota = { limitPerMin: 60, windowMs: 60000 }
  readonly languages = ['zh', 'chs']

  async search(query: SubtitleQuery): Promise<SubtitleCandidate[]> {
    const title = query.title.trim() === '' ? '模拟作品' : query.title.trim()
    return [
      {
        providerSubId: 'mock-zh',
        title,
        lang: 'chs',
        release: null,
        fileName: null,
        hash: null,
        downloadUrl: null,
      },
    ]
  }

  async detail(providerSubId: string): Promise<SubtitleDetail> {
    const candidate = (await this.search({ title: '模拟作品', year: null }))[0]
    return { ...candidate, providerSubId, downloadUrl: `mock://subtitle/${encodeURIComponent(providerSubId)}` }
  }

  async download(_downloadUrl: string): Promise<SubtitlePayload> {
    return { bytes: new TextEncoder().encode(MOCK_SUBTITLE_SRT), fileName: 'mock.zh.srt' }
  }
}
