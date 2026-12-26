import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import {
  audioCacheKey,
  audioTracksOf,
  defaultAudioTrack,
  isPlayableAudio,
  needsAudioTrackSwitch,
} from '../src/main/media/playback.ts'
import { startTestServer } from './helpers/server.ts'

async function setup(probe: Record<string, unknown>) {
  const dataRoot = mkdtempSync(join(tmpdir(), 'keeper-audio-'))
  const mediaRoot = join(dataRoot, 'media-root')
  mkdirSync(join(mediaRoot, 'media', 'video'), { recursive: true })
  writeFileSync(join(mediaRoot, 'media', 'video', 'sample.mkv'), Buffer.alloc(4096, 1))

  ensureDatabases(dataRoot)
  const db = new DatabaseSync(join(dataRoot, 'user.db'))
  createAccount(db, 'admin', 'Keeper2026pw', Date.now())
  const account = findAccount(db, 'admin')!
  const session = issueSession(db, account.account_id, systemClock)

  const libraryDb = new DatabaseSync(join(dataRoot, 'library.db'))
  libraryDb
    .prepare(
      `INSERT INTO library_file (id, path, kind, format, size_bytes, mtime, probe_state, probe_json, state, created_at, updated_at)
       VALUES ('f1', 'media/video/sample.mkv', 'video', 'mkv', 4096, 12345, 'ok', ?, 'usable', 1, 1)`,
    )
    .run(JSON.stringify(probe))

  writeFileSync(join(dataRoot, 'config.json'), JSON.stringify({ resourcePath: mediaRoot }), 'utf8')
  const server = await startTestServer({ root: dataRoot, db, libraryDb })
  const base = `http://127.0.0.1:${server.port}`
  return { server, db, libraryDb, dataRoot, base, token: session.token as string }
}

test('MB-PLAY-01 音轨识别与默认选择：DTS/EAC3 不支持，优先切到可解码的 AAC', () => {
  assert.equal(isPlayableAudio('aac'), true)
  assert.equal(isPlayableAudio('eac3'), false)
  assert.equal(isPlayableAudio('dts'), false)

  const tracks = audioTracksOf({
    audioTracks: [
      { index: 1, codec: 'dts', channels: 6, language: 'chi', default: true },
      { index: 2, codec: 'eac3', channels: 6, language: 'chi' },
      { index: 3, codec: 'aac', channels: 6, language: 'chi' },
      { index: 4, codec: 'aac', channels: 2, language: 'chi' },
    ],
  })
  assert.equal(tracks.length, 4)
  assert.deepEqual(
    tracks.map((track) => track.supported),
    [false, false, true, true],
  )
  assert.equal(needsAudioTrackSwitch(tracks), true)
  assert.equal(defaultAudioTrack(tracks)?.index, 3, '默认 DTS 不支持时自动选第一条 AAC')

  const aacFirst = audioTracksOf({ audioTracks: [{ index: 1, codec: 'aac', channels: 2 }] })
  assert.equal(needsAudioTrackSwitch(aacFirst), false)
  assert.equal(defaultAudioTrack(aacFirst)?.index, 1)

  const keyA = audioCacheKey({ path: 'a.mkv', size: 1, mtime: 10, trackIndex: 3, codec: 'aac', copy: true })
  const keyB = audioCacheKey({ path: 'a.mkv', size: 1, mtime: 10, trackIndex: 1, codec: 'dts', copy: false })
  assert.notEqual(keyA, keyB)
})

test('MB-PLAY-02 audio-tracks：默认 DTS 且含 AAC 音轨 → external 并默认选中 AAC', async () => {
  const { server, db, libraryDb, base, token } = await setup({
    container: 'matroska,webm',
    durationSeconds: 2669,
    audioTracks: [
      { index: 1, codec: 'dts', channels: 6, language: 'chi', default: true },
      { index: 2, codec: 'eac3', channels: 6, language: 'chi' },
      { index: 3, codec: 'aac', channels: 6, language: 'chi' },
      { index: 4, codec: 'aac', channels: 2, language: 'chi' },
    ],
  })
  try {
    const res = await fetch(`${base}/api/media/audio-tracks?path=${encodeURIComponent('media/video/sample.mkv')}`, {
      headers: { 'x-keeper-token': token },
    })
    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      mode: string
      defaultTrack: number
      tracks: { index: number; supported: boolean }[]
    }
    assert.equal(body.mode, 'external')
    assert.equal(body.defaultTrack, 3)
    assert.deepEqual(
      body.tracks.map((track) => track.supported),
      [false, false, true, true],
    )
  } finally {
    await server.close()
    libraryDb.close()
    db.close()
  }
})

test('MB-PLAY-03 audio-tracks：AAC 默认音轨的 mp4 → direct，不进入外部音轨', async () => {
  const { server, db, libraryDb, base, token } = await setup({
    container: 'mov,mp4,m4a,3gp,3g2,mj2',
    durationSeconds: 100,
    audioTracks: [{ index: 1, codec: 'aac', channels: 2, language: 'chi', default: true }],
  })
  try {
    const res = await fetch(`${base}/api/media/audio-tracks?path=${encodeURIComponent('media/video/sample.mkv')}`, {
      headers: { 'x-keeper-token': token },
    })
    const body = (await res.json()) as { mode: string; defaultTrack: number }
    assert.equal(body.mode, 'direct')
    assert.equal(body.defaultTrack, 1)
  } finally {
    await server.close()
    libraryDb.close()
    db.close()
  }
})

test('MB-PLAY-04 audio-track：命中已缓存 m4a 返回 ready，audio-file 支持 Range 播放', async () => {
  const { server, db, libraryDb, dataRoot, base, token } = await setup({
    container: 'mov,mp4,m4a,3gp,3g2,mj2',
    durationSeconds: 3737,
    audioTracks: [{ index: 1, codec: 'eac3', channels: 6, language: 'eng', default: true }],
  })
  try {
    const key = audioCacheKey({
      path: 'media/video/sample.mkv',
      size: 4096,
      mtime: 12345,
      trackIndex: 1,
      codec: 'eac3',
      copy: false,
    })
    const cacheDir = join(dataRoot, 'cache', 'audio-tracks')
    mkdirSync(cacheDir, { recursive: true })
    const cacheBytes = Buffer.alloc(2048, 7)
    writeFileSync(join(cacheDir, `${key}.m4a`), cacheBytes)

    const res = await fetch(`${base}/api/media/audio-track`, {
      method: 'POST',
      headers: { 'x-keeper-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'media/video/sample.mkv', track: 1 }),
    })
    assert.equal(res.status, 200)
    const body = (await res.json()) as { state: string; key: string; url: string }
    assert.equal(body.state, 'ready')
    assert.equal(body.key, key)
    assert.equal(body.url, `/api/media/audio-file?key=${key}`)

    const noAuth = await fetch(`${base}/api/media/audio-file?key=${key}`)
    assert.equal(noAuth.status, 401)

    const served = await fetch(`${base}/api/media/audio-file?key=${key}&token=${token}`, {
      headers: { range: 'bytes=0-1023' },
    })
    assert.equal(served.status, 206)
    assert.equal(served.headers.get('content-range'), 'bytes 0-1023/2048')
    assert.equal(served.headers.get('content-type')?.includes('audio/mp4'), true)
    const chunk = Buffer.from(await served.arrayBuffer())
    assert.deepEqual(chunk, cacheBytes.subarray(0, 1024))
  } finally {
    await server.close()
    libraryDb.close()
    db.close()
  }
})
