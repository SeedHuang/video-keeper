import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  findLocalCoverFile,
  normalizeCoverText,
  normalizeKugouCoverUrl,
  pickItunesCoverUrls,
  pickKugouCoverUrls,
  pickMusicBrainzCoverUrls,
  pickTmdbPosterUrls,
  searchItunesCovers,
  searchKugouCovers,
  searchMusicBrainzCovers,
  searchTmdbCovers,
  upgradeItunesArtwork,
} from '../src/main/library/covers/providers.ts'

test('TC-COVER-P1 本地同目录封面：优先 cover，其次 folder/albumart/poster', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-cover-local-'))
  assert.equal(findLocalCoverFile([dir]), null)
  writeFileSync(join(dir, 'Poster.JPG'), 'x')
  assert.equal(findLocalCoverFile([dir]), join(dir, 'Poster.JPG'))
  writeFileSync(join(dir, 'Folder.jpg'), 'x')
  assert.equal(findLocalCoverFile([dir]), join(dir, 'Folder.jpg'))
  const missing = join(dir, 'nope')
  assert.equal(findLocalCoverFile([missing, dir]), join(dir, 'Folder.jpg'))
})

test('TC-COVER-P2 酷狗候选：标题精确匹配优先、歌手加权、http 升 https、{size}=400', () => {
  const payload = {
    data: {
      info: [
        {
          songname: '告白气球 (3D环绕版)',
          singername: '周杰伦',
          trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/aaa.jpg' },
        },
        {
          songname: '告白气球',
          singername: '周杰伦',
          trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/bbb.jpg' },
        },
        { songname: '完全无关', singername: '别人', trans_param: { union_cover: 'http://x/{size}/c.jpg' } },
      ],
    },
  }
  const urls = pickKugouCoverUrls(payload, '告白气球', ['周杰伦'])
  assert.equal(urls.length, 2)
  assert.equal(urls[0], 'https://imge.kugou.com/stdmusic/400/bbb.jpg')
  assert.equal(urls[1], 'https://imge.kugou.com/stdmusic/400/aaa.jpg')
  assert.equal(normalizeKugouCoverUrl('ftp://x'), null)
  assert.equal(normalizeKugouCoverUrl(undefined), null)
  assert.deepEqual(pickKugouCoverUrls({ data: { info: [] } }, '告白气球', ['周杰伦']), [])
  // 标题完全对不上时不接受，避免拿错歌
  assert.deepEqual(
    pickKugouCoverUrls(
      { data: { info: [{ songname: '晴天', singername: '周杰伦', trans_param: { union_cover: 'http://imge.kugou.com/a/{size}.jpg' } }] } },
      '告白气球',
      ['周杰伦'],
    ),
    [],
  )
})

test('TC-COVER-P3 酷狗搜索请求：带标题+歌手，默认接口输出候选', async () => {
  let seenUrl = ''
  const fakeFetch = (async (url: string) => {
    seenUrl = url
    return new Response(
      JSON.stringify({
        data: {
          info: [
            {
              songname: '告白气球',
              singername: '周杰伦',
              trans_param: { union_cover: 'http://imge.kugou.com/stdmusic/{size}/20200620/x.jpg' },
            },
          ],
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }) as unknown as typeof fetch
  const found = await searchKugouCovers(
    { title: '告白气球', kind: 'music', artists: ['周杰伦'], album: null, localDirs: [] },
    fakeFetch,
  )
  assert.ok(seenUrl.startsWith('https://mobilecdn.kugou.com/api/v3/search/song?'))
  assert.ok(seenUrl.includes(encodeURIComponent('告白气球 周杰伦')))
  assert.deepEqual(found, [
    { source: 'kugou', url: 'https://imge.kugou.com/stdmusic/400/20200620/x.jpg' },
  ])
})

test('TC-COVER-P4 iTunes：标题/歌手匹配，artworkUrl100 升级 600x600', () => {
  const payload = {
    results: [
      {
        trackName: '告白气球',
        artistName: '周杰伦',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg',
      },
      {
        trackName: '七里香',
        artistName: '周杰伦',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/b/100x100bb.jpg',
      },
      {
        trackName: '告白气球',
        artistName: '翻唱者',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/c/100x100bb.jpg',
      },
    ],
  }
  const urls = pickItunesCoverUrls(payload, '告白气球', ['周杰伦'])
  assert.equal(urls[0], 'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg')
  assert.equal(urls.length, 2)
  assert.equal(upgradeItunesArtwork('not-a-url'), null)
  assert.equal(upgradeItunesArtwork('/relative/100x100bb.jpg'), null)
})

test('TC-COVER-P5 iTunes 搜索：按类型选 entity（歌曲/有声书）', async () => {
  const urls: string[] = []
  const fakeFetch = (async (url: string) => {
    urls.push(url)
    return new Response(
      JSON.stringify({
        results: [
          {
            trackName: '告白气球',
            artistName: '周杰伦',
            artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg',
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }) as unknown as typeof fetch
  const music = await searchItunesCovers(
    { title: '告白气球', kind: 'music', artists: ['周杰伦'], album: null, localDirs: [] },
    fakeFetch,
  )
  assert.equal(music.length, 1)
  assert.ok(urls[0].includes('entity=song'))
  await searchItunesCovers(
    { title: '三体', kind: 'audiobook', artists: ['演播者'], album: null, localDirs: [] },
    fakeFetch,
  )
  assert.ok(urls[1].includes('entity=audiobook'))
})

test('TC-COVER-P6 MusicBrainz：recording 命中 release 生成 Cover Art Archive 候选', async () => {
  assert.deepEqual(
    pickMusicBrainzCoverUrls(
      { recordings: [{ score: 100, title: '告白气球', releases: [{ id: 'rel-1' }, { id: 'rel-1' }] }] },
      '告白气球',
    ),
    ['https://coverartarchive.org/release/rel-1/front-500'],
  )
  // 低分或标题对不上的 recording 丢弃
  assert.deepEqual(
    pickMusicBrainzCoverUrls(
      {
        recordings: [
          { score: 20, title: '告白气球', releases: [{ id: 'rel-low' }] },
          { score: 100, title: '七里香', releases: [{ id: 'rel-other' }] },
        ],
      },
      '告白气球',
    ),
    [],
  )
  let seenUrl = ''
  const fakeFetch = (async (url: string) => {
    seenUrl = url
    return new Response(
      JSON.stringify({ recordings: [{ score: 100, title: '告白气球', releases: [{ id: 'rel-9' }] }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }) as unknown as typeof fetch
  const found = await searchMusicBrainzCovers(
    { title: '告白气球', kind: 'music', artists: ['周杰伦'], album: null, localDirs: [] },
    fakeFetch,
  )
  assert.ok(seenUrl.startsWith('https://musicbrainz.org/ws/2/recording?query='))
  assert.ok(decodeURIComponent(seenUrl).includes('recording:"告白气球" AND artist:"周杰伦"'))
  assert.deepEqual(found, [
    { source: 'musicbrainz', url: 'https://coverartarchive.org/release/rel-9/front-500' },
  ])
})

test('TC-COVER-P7 标题归一化：全半角、大小写、标点弱化但保留括号版次信息', () => {
  assert.notEqual(normalizeCoverText('告白气球（Live）'), normalizeCoverText('告白气球'))
  assert.equal(normalizeCoverText('告白气球（Live）'), '告白气球live')
  assert.equal(normalizeCoverText('ＡＢＣ'), normalizeCoverText('abc'))
  assert.equal(normalizeCoverText('Hello, World!'), normalizeCoverText('hello world'))
})

test('TC-COVER-P8 TMDB 海报候选：严格标题匹配、年份加权、外文名可用、拒绝错片', () => {
  const payload = {
    results: [
      { title: '九门提督', release_date: '2026-01-01', poster_path: '/wrong.jpg' },
      { title: '九门', release_date: '2024-01-01', poster_path: '/old.jpg' },
      { title: '九门', release_date: '2026-05-01', poster_path: '/right.jpg' },
      { title: '别的电影', release_date: '2026-01-01', poster_path: '/other.jpg' },
      { original_title: 'The Nine Gates', release_date: '2026-01-01', poster_path: '/foreign.jpg' },
    ],
  }
  const urls = pickTmdbPosterUrls(payload, ['九门', 'The Nine Gates'], 2026, 'movie')
  assert.equal(urls[0], 'https://image.tmdb.org/t/p/w500/right.jpg')
  assert.ok(urls.includes('https://image.tmdb.org/t/p/w500/foreign.jpg'))
  assert.ok(!urls.includes('https://image.tmdb.org/t/p/w500/wrong.jpg'))
  assert.ok(!urls.includes('https://image.tmdb.org/t/p/w500/other.jpg'))
})

test('TC-COVER-P9 TMDB 搜索：Bearer 令牌、影视端点与年份参数、外文名二次搜索', async () => {
  const seen: Array<{ url: string; auth: string }> = []
  const payloads: unknown[] = [
    { results: [] },
    { results: [{ name: '九门', first_air_date: '2026-02-01', poster_path: '/nine.jpg' }] },
  ]
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    seen.push({ url, auth: headers.get('authorization') ?? '' })
    const body = payloads[Math.min(seen.length - 1, payloads.length - 1)]
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  const found = await searchTmdbCovers(
    {
      title: '九门',
      kind: 'tvseries',
      artists: [],
      album: null,
      localDirs: [],
      year: 2026,
      foreignTitle: 'The Nine Gates',
    },
    fakeFetch,
    'tmdb-token-xyz',
  )
  assert.equal(seen.length, 2)
  assert.ok(seen[0].url.startsWith('https://api.themoviedb.org/3/search/tv?'))
  const first = new URL(seen[0].url)
  assert.equal(first.searchParams.get('query'), '九门')
  assert.equal(first.searchParams.get('first_air_date_year'), '2026')
  assert.equal(first.searchParams.get('language'), 'zh-CN')
  assert.equal(new URL(seen[1].url).searchParams.get('query'), 'The Nine Gates')
  assert.ok(seen.every((s) => s.auth === 'Bearer tmdb-token-xyz'))
  assert.deepEqual(found, [{ source: 'tmdb', url: 'https://image.tmdb.org/t/p/w500/nine.jpg' }])

  // 空令牌不发请求
  const emptyCalls = { count: 0 }
  const emptyFetch = (async () => {
    emptyCalls.count += 1
    return new Response('{}', { status: 200 })
  }) as unknown as typeof fetch
  assert.deepEqual(
    await searchTmdbCovers(
      { title: '九门', kind: 'movie', artists: [], album: null, localDirs: [] },
      emptyFetch,
      '   ',
    ),
    [],
  )
  assert.equal(emptyCalls.count, 0)
})
