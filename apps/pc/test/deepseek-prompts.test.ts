import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildClassifyRequest,
  buildDetailRequest,
  parseClassifyResponse,
  parseDetailResponse,
  sanitizeDetailData,
} from '../src/main/library/deepseek-sync/prompts.ts'

test('TC-DS-P1 分类请求含 key/name 与严格枚举，maxTokens ≤ 1024', () => {
  const req = buildClassifyRequest([{ key: 'root|九门|2026', name: '九门.E01.mkv', year: 2026, hint: 'video' }])
  assert.ok(req.system.includes('movie|tvseries|shortVideo|music|audiobook|unknown'))
  assert.ok(req.user.includes('root|九门|2026'))
  assert.ok(req.maxTokens > 0 && req.maxTokens <= 1024)
  assert.ok(buildClassifyRequest(Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, name: `n${i}`, year: null, hint: 'video' }))).maxTokens <= 1024)
})

test('TC-DS-P2 分类响应校验：json / keys / enum 三类失败', () => {
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k1","type":"movie"}]}', ['k1']), {
    ok: true,
    kinds: { k1: 'movie' },
  })
  assert.deepEqual(parseClassifyResponse('not json', ['k1']), { ok: false, reason: 'json' })
  assert.deepEqual(parseClassifyResponse('{"items":[]}', ['k1']), { ok: false, reason: 'keys' })
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k2","type":"movie"}]}', ['k1']), { ok: false, reason: 'keys' })
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k1","type":"video"}]}', ['k1']), { ok: false, reason: 'enum' })
  assert.deepEqual(parseClassifyResponse('{"items":[{"key":"k1","type":"movie"},{"key":"k1","type":"movie"}]}', ['k1']), {
    ok: false,
    reason: 'keys',
  })
})

test('TC-DS-P3 详情请求按类型给 schema，maxTokens = min(8192, n*800)', () => {
  const movie = buildDetailRequest('movie', [{ key: 'root|九门|2026', name: '九门', year: 2026 }])
  assert.ok(movie.system.includes('originWork'))
  assert.ok(movie.system.includes('lead/supporting/guest/cameo/self/narrator'))
  assert.equal(movie.maxTokens, 800)
  const ep = buildDetailRequest('episode', [{ key: 'episode|root|九门|2026|S01E01', name: '九门', year: 2026, season: 1, episode: 1 }])
  assert.ok(ep.system.includes('airDate'))
  assert.ok(ep.user.includes('"season":1'))
  assert.equal(buildDetailRequest('movie', Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, name: `n${i}`, year: null }))).maxTokens, 8192)
})

test('TC-DS-P4 详情响应校验：key 一一对应、status 枚举、单字段丢弃、候选校验', () => {
  const okBody = JSON.stringify({
    items: [
      {
        key: 'k1',
        status: 'ok',
        data: {
          zhName: '九门',
          year: 2026,
          overview: '简介',
          tags: ['悬疑', ''],
          cast: [
            { actor: '张三', character: '李四', role: 'lead', ord: 1 },
            { actor: '', character: '', role: 'lead' },
            { actor: '王五', role: 'boss' },
          ],
          originWork: { zhName: '原著小说', year: 2010, author: [{ name: '作者甲', foreignName: 'A' }, { name: '' }] },
        },
        candidates: [],
        error: null,
      },
    ],
  })
  const parsed = parseDetailResponse(okBody, ['k1'], () => 'movie')
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    const item = parsed.items[0]
    assert.equal(item.status, 'ok')
    assert.equal(item.data?.zhName, '九门')
    assert.deepEqual(item.data?.tags, ['悬疑'])
    assert.equal(item.data?.cast?.length, 1, '非法 cast 项被丢弃')
    assert.equal(item.data?.originWork?.author.length, 1)
  }

  const multi = JSON.stringify({
    items: [
      { key: 'k1', status: 'ambiguous', data: null, candidates: [{ title: '九门', foreignName: null, year: 2026, type: 'tvseries', overview: 'x' }], error: null },
      { key: 'k2', status: 'ambiguous', data: null, candidates: [], error: null },
      { key: 'k3', status: 'ok', data: { zhName: 123 }, candidates: [], error: null },
    ],
  })
  const parsedMulti = parseDetailResponse(multi, ['k1', 'k2', 'k3'], () => 'tvseries')
  assert.equal(parsedMulti.ok, true)
  if (parsedMulti.ok) {
    assert.equal(parsedMulti.items[0].status, 'ambiguous')
    assert.equal(parsedMulti.items[0].candidates.length, 1)
    assert.equal(parsedMulti.items[1].status, 'failed', '空候选记 failed')
    assert.equal(parsedMulti.items[2].status, 'ok', 'data 字段类型错只丢弃该字段')
    assert.deepEqual(parsedMulti.items[2].data, {})
  }

  assert.deepEqual(parseDetailResponse('{', ['k1'], () => 'movie'), { ok: false, reason: 'json' })
  assert.deepEqual(parseDetailResponse('{"items":[{"key":"k1","status":"weird"}]}', ['k1'], () => 'movie'), {
    ok: false,
    reason: 'enum',
  })
  assert.deepEqual(parseDetailResponse('{"items":[]}', ['k1'], () => 'movie'), { ok: false, reason: 'keys' })
})

test('TC-DS-P5 sanitizeDetailData：非对象返回 null，episode 不收 originWork，music 收 album', () => {
  assert.equal(sanitizeDetailData(null, 'movie'), null)
  assert.equal(sanitizeDetailData([], 'movie'), null)
  const music = sanitizeDetailData(
    { zhName: '歌', voicers: ['歌手甲'], album: { zhName: '专辑', year: 2020 }, originWork: { zhName: '原曲' } },
    'music',
  )
  assert.deepEqual(music?.voicers, ['歌手甲'])
  assert.equal(music?.album?.zhName, '专辑')
  assert.equal(music?.originWork?.zhName, '原曲')
  const ep = sanitizeDetailData({ zhName: '第一集', airDate: '2026-01-02', originWork: { zhName: '不应保留' } }, 'episode')
  assert.equal(ep?.airDate, '2026-01-02')
  assert.equal(ep?.originWork, undefined)

  // audiobook 也按 §8.1 收 album，并被 parseDetailResponse 保留；提示词含 album 字段说明
  const book = sanitizeDetailData(
    { zhName: '书', voicers: ['演播甲'], album: { zhName: '有声专辑', year: 2021 }, cast: [{ actor: '演播甲', character: '角色乙' }] },
    'audiobook',
  )
  assert.deepEqual(book?.album, { zhName: '有声专辑', year: 2021 })
  const parsedBook = parseDetailResponse(
    JSON.stringify({ items: [{ key: 'k1', status: 'ok', data: { zhName: '书', album: { zhName: '有声专辑', year: 2021 } }, candidates: [], error: null }] }),
    ['k1'],
    () => 'audiobook',
  )
  assert.equal(parsedBook.ok, true)
  if (parsedBook.ok) assert.equal(parsedBook.items[0].data?.album?.zhName, '有声专辑')
  assert.ok(buildDetailRequest('audiobook', [{ key: 'k1', name: '书', year: 2021 }]).system.includes('album({zhName, year})'))
})
