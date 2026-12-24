import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createAccount, findAccount } from '../src/main/account/store.ts'
import { issueSession } from '../src/main/auth/session.ts'
import { systemClock } from '../src/main/clock.ts'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import { ImportService, copyFileStream, mediaDirFor, uniqueName, type ImportTaskState } from '../src/main/library/import.ts'
import { startTestServer } from './helpers/server.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-import-'))
  ensureDatabases(join(root, 'data'))
  const libraryDb = new DatabaseSync(join(root, 'data', 'library.db'))
  const resource = join(root, 'resource')
  mkdirSync(resource, { recursive: true })
  const source = join(root, 'source')
  mkdirSync(source, { recursive: true })
  return { root, libraryDb, resource, source }
}

function waitDone(service: ImportService, id: string): Promise<ImportTaskState> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const tick = () => {
      const task = service.get(id)
      if (task !== null && ['done', 'failed', 'canceled'].includes(task.phase)) return resolve(task)
      if (Date.now() - start > 5000) return reject(new Error('import timeout'))
      setTimeout(tick, 10)
    }
    tick()
  })
}

test('P5 TC-B3-17 导入：复制进 media 子目录、立即索引并触发探测', async () => {
  const { libraryDb, resource, source } = setup()
  try {
    const video = join(source, '流浪地球.2019.1080p.BluRay.x264.mkv')
    const audio = join(source, 'theme.mp3')
    const note = join(source, 'note.txt')
    writeFileSync(video, Buffer.alloc(2048, 1))
    writeFileSync(audio, Buffer.alloc(1024, 2))
    writeFileSync(note, 'x')

    let probed = 0
    const service = new ImportService({
      libraryDb,
      resourceRoot: () => resource,
      probe: async () => {
        probed += 1
      },
    })
    const task = service.enqueue([video, audio, note])
    const done = await waitDone(service, task.id)

    assert.equal(done.phase, 'done')
    assert.equal(done.files.filter((f) => f.status === 'done').length, 2, '两个媒体文件被复制')
    assert.equal(done.files.find((f) => f.name === 'note.txt')?.status, 'skipped', '不支持类型被跳过并给原因')
    assert.match(done.files.find((f) => f.name === 'note.txt')?.reason ?? '', /不支持/)
    assert.equal(existsSync(join(resource, 'media', 'video', '流浪地球.2019.1080p.BluRay.x264.mkv')), true)
    assert.equal(existsSync(join(resource, 'media', 'audio', 'theme.mp3')), true)
    assert.equal(probed, 1, '导入后触发探测')
    assert.equal(done.scanned >= 2, true, '导入后立即索引')
    assert.equal(mediaDirFor('a.SRT'), 'media/subtitles')
  } finally {
    libraryDb.close()
  }
})

test('P5 TC-B3-19 同名自动改名，内容相同去重', async () => {
  const { libraryDb, resource, source } = setup()
  try {
    const dirA = join(source, 'a')
    const dirB = join(source, 'b')
    mkdirSync(dirA)
    mkdirSync(dirB)
    const first = join(dirA, 'movie.mkv')
    const second = join(dirB, 'movie.mkv')
    writeFileSync(first, Buffer.alloc(64, 1))
    writeFileSync(second, Buffer.alloc(64, 2))

    const service = new ImportService({ libraryDb, resourceRoot: () => resource })
    await waitDone(service, service.enqueue([first]).id)
    const task2 = await waitDone(service, service.enqueue([second]).id)
    assert.equal(task2.files[0].status, 'done')
    assert.equal(task2.files[0].relativePath, 'media/video/movie (2).mkv', '同名自动改名')
    assert.deepEqual(readdirSync(join(resource, 'media', 'video')).sort(), ['movie (2).mkv', 'movie.mkv'])

    // 内容相同（哪怕文件名不同）→ 视为已在库里
    const duplicate = join(dirB, 'movie-copy.mkv')
    writeFileSync(duplicate, Buffer.alloc(64, 1))
    const task3 = await waitDone(service, service.enqueue([duplicate]).id)
    assert.equal(task3.files[0].status, 'skipped')
    assert.match(task3.files[0].reason ?? '', /库里已有相同文件/)

    assert.equal(uniqueName(join(resource, 'media', 'video'), 'movie.mkv'), 'movie (3).mkv', '已有两份时继续递增')
  } finally {
    libraryDb.close()
  }
})

test('P5 TC-B3-20 进度可见且可取消，取消不留半成品', async () => {
  const { libraryDb, resource, source } = setup()
  try {
    const video = join(source, 'big.mkv')
    writeFileSync(video, Buffer.alloc(1024 * 1024, 3))
    const seen: number[] = []

    let service: ImportService
    service = new ImportService({
      libraryDb,
      resourceRoot: () => resource,
      // 模拟慢复制：先报一半进度，再等取消
      copyImpl: async (_source, _part, onChunk, isCanceled) => {
        onChunk(512 * 1024)
        seen.push(service.list()[0].copiedBytes)
        await new Promise((resolve) => setTimeout(resolve, 30))
        service.cancel(service.list()[0].id)
        return !isCanceled()
      },
    })
    const task = await waitDone(service, service.enqueue([video]).id)

    assert.equal(seen[0] > 0, true, '复制过程回报进度')
    assert.equal(task.files[0].status, 'canceled', '取消后文件标记 canceled')
    assert.equal(task.phase, 'canceled')
    const dir = join(resource, 'media', 'video')
    assert.deepEqual(existsSync(dir) ? readdirSync(dir) : [], [], '取消后不留目标文件与 .part')
  } finally {
    libraryDb.close()
  }
})

test('P5 TC-B3-22 写流失败不会挂起或崩溃，且不留半成品', async () => {
  const { source, resource } = setup()
  const input = join(source, 'a.mkv')
  writeFileSync(input, Buffer.alloc(1024, 7))
  const part = join(resource, 'no-such-dir', 'a.mkv.part')
  await assert.rejects(
    () => copyFileStream(input, part, () => {}, () => false),
    /ENOENT/,
    '目标目录不可写时以异常返回，而不是未捕获 error 或永久挂起',
  )
  assert.equal(existsSync(part), false, '失败不留 .part')
})

test('P5 TC-B3-23 探测失败不改整批终态，索引后不可再取消', async () => {
  const { libraryDb, resource, source } = setup()
  try {
    const video = join(source, 'probe.mkv')
    writeFileSync(video, Buffer.alloc(256, 5))

    const probeControl: { release: (() => void) | null } = { release: null }
    const service = new ImportService({
      libraryDb,
      resourceRoot: () => resource,
      probe: () =>
        new Promise<void>((_resolve, reject) => {
          probeControl.release = () => reject(new Error('ffprobe crashed'))
        }),
    })
    const task = service.enqueue([video])
    await new Promise<void>((resolve) => {
      const tick = (): void => {
        if (service.get(task.id)?.phase === 'probing') return resolve()
        setTimeout(tick, 10)
      }
      tick()
    })
    assert.equal(service.cancel(task.id), false, '进入探测阶段后不允许取消')
    probeControl.release?.()
    const done = await waitDone(service, task.id)
    assert.equal(done.phase, 'done', '探测失败不把整批标 failed')
    assert.match(done.probeError ?? '', /ffprobe crashed/)
    assert.equal(done.files[0].status, 'done')
  } finally {
    libraryDb.close()
  }
})

test('P5 TC-B3-21 未配置资源目录直接失败，/api/library/imports 需鉴权', async () => {
  const { root, libraryDb, resource } = setup()
  const userDb = new DatabaseSync(join(root, 'data', 'user.db'))
  try {
    const noRoot = new ImportService({ libraryDb, resourceRoot: () => null })
    const failed = await waitDone(noRoot, noRoot.enqueue([join(root, 'x.mkv')]).id)
    assert.equal(failed.phase, 'failed')
    assert.equal(failed.error, 'E_NO_RESOURCE')

    createAccount(userDb, 'admin', 'Keeper2026pw', Date.now())
    const token = issueSession(userDb, findAccount(userDb, 'admin')!.account_id, systemClock).token as string
    const service = new ImportService({ libraryDb, resourceRoot: () => resource })
    const server = await startTestServer({ root: join(root, 'data'), db: userDb, importService: service })
    try {
      const anon = await fetch(`http://127.0.0.1:${server.port}/api/library/imports`)
      assert.equal(anon.status, 401, '未登录拿不到导入任务')
      const res = await fetch(`http://127.0.0.1:${server.port}/api/library/imports`, {
        headers: { 'x-keeper-token': token },
      })
      assert.equal(res.status, 200)
      const body = (await res.json()) as { items: unknown[] }
      assert.equal(Array.isArray(body.items), true)
    } finally {
      await server.close()
    }
  } finally {
    userDb.close()
    libraryDb.close()
  }
})
