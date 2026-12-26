import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebLookup, searchDoubanSuggest, searchTmdb } from '../src/main/library/deepseek-sync/web-lookup.ts'

const jsonResponse = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })

test('TC-DS-WEB1 豆瓣联想解析：标题/年份/集数推断剧集并保留来源', async () => {
  const calls: string[] = []
  const fakeFetch = (async (url: string) => {
    calls.push(url)
    return jsonResponse([
      { title: '九门', sub_title: '九门', year: '2026', episode: '30', id: '1', type: 'movie' },
      { title: '老九门', sub_title: '老九门', year: '2016', episode: '48', id: '2', type: 'movie' },
      { title: '九门电影', year: '2024', id: '3', type: 'movie' },
    ])
  }) as unknown as typeof fetch

  const list = await searchDoubanSuggest('九门', fakeFetch)

  assert.ok(calls[0].includes('subject_suggest?q=%E4%B9%9D%E9%97%A8'), '中文查询词做 URL 编码')
  assert.equal(list.length, 3)
  assert.equal(list[0].title, '九门')
  assert.equal(list[0].year, 2026)
  assert.equal(list[0].type, 'tvseries', '带集数的条目按剧集处理')
  assert.equal(list[0].episodeCount, 30)
  assert.equal(list[0].source, 'douban')
  assert.equal(list[2].type, 'movie', '无集数按电影处理')
})

test('TC-DS-WEB2 TMDB 备用检索与类型过滤，非影视类型不联网', async () => {
  const urls: string[] = []
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    urls.push(url)
    if (url.includes('douban')) return jsonResponse({ error: 'down' }, 500)
    assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer tmdb-token')
    return jsonResponse({
      results: [
        {
          name: '九门',
          original_name: 'Jiu Men',
          first_air_date: '2026-01-01',
          overview: '网站简介',
        },
      ],
    })
  }) as unknown as typeof fetch

  const fromTmdb = await searchTmdb('九门', null, 'tvseries', 'tmdb-token', fakeFetch)
  assert.equal(fromTmdb[0].title, '九门')
  assert.equal(fromTmdb[0].foreignName, 'Jiu Men')
  assert.equal(fromTmdb[0].year, 2026)
  assert.equal(fromTmdb[0].overview, '网站简介')
  assert.equal(fromTmdb[0].source, 'tmdb')

  const lookup = createWebLookup({ fetch: fakeFetch, getTmdbToken: () => 'tmdb-token' })
  const found = await lookup({ name: '九门', year: null, kind: 'tvseries' })
  assert.equal(found.length, 1)
  assert.equal(found[0].source, 'tmdb')

  const before = urls.length
  const music = await lookup({ name: '告白气球', year: null, kind: 'music' })
  assert.deepEqual(music, [], '音乐不走影视网站检索')
  assert.equal(urls.length, before, '非影视类型不发任何网络请求')
})

test('TC-DS-WEB3 豆瓣条目详情补全剧集资料，单集复用同一查询缓存', async () => {
  const urls: string[] = []
  const fakeFetch = (async (url: string) => {
    urls.push(url)
    if (url.includes('subject_suggest')) {
      return jsonResponse([{ title: '九门', year: '2026', episode: '30', id: '26811535', type: 'movie' }])
    }
    if (url.includes('/rexxar/api/v2/tv/26811535')) {
      return jsonResponse({
        title: '九门',
        year: '2026',
        intro: '剧集简介',
        directors: [{ name: '柏杉' }],
        actors: [{ name: '陈伟霆' }, { name: '陈瑶' }],
        genres: ['剧情', '奇幻'],
        aka: ['老九门2'],
        cover_url: 'https://img.example/poster.jpg',
        pubdate: ['2026-07-30(中国大陆)'],
        episodes_count: 30,
        subtype: 'tv',
      })
    }
    return jsonResponse({}, 404)
  }) as unknown as typeof fetch

  const lookup = createWebLookup({ fetch: fakeFetch })
  const first = await lookup({ name: '九门', year: 2026, kind: 'episode', season: 1, episode: 1 })
  assert.equal(first[0].title, '九门')
  assert.equal(first[0].type, 'tvseries')
  assert.deepEqual(first[0].directors, ['柏杉'])
  assert.deepEqual(first[0].cast, ['陈伟霆', '陈瑶'])
  assert.deepEqual(first[0].tags, ['剧情', '奇幻'])
  assert.equal(first[0].overview, '剧集简介')
  assert.equal(first[0].poster, 'https://img.example/poster.jpg')
  assert.ok(urls.some((u) => u.includes('/rexxar/api/v2/tv/26811535')), '抓取豆瓣移动端条目详情')

  const callsAfterFirst = urls.length
  const second = await lookup({ name: '九门', year: 2026, kind: 'episode', season: 1, episode: 2 })
  assert.equal(second[0].cast?.length, 2)
  assert.equal(urls.length, callsAfterFirst, '同剧多集复用缓存，不重复联网')
})
