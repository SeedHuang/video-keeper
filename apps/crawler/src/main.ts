import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../../pc/src/main/db/migrate.ts'
import { resolveDataRoot } from '../../pc/src/main/db/paths.ts'
import { recoverRunning } from './db/recover.ts'
import { seedDemoSource } from './db/seed.ts'
import { createSidecar, SIDECAR_VERSION } from './http/server.ts'
import { acquireInstanceLock } from './lifecycle.ts'

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const root = argValue('--root') ?? resolveDataRoot()
ensureDatabases(root)
const release = acquireInstanceLock(root)

const db = new DatabaseSync(join(root, 'crawler.db'))
db.exec('PRAGMA busy_timeout = 5000;')
const libraryDb = new DatabaseSync(join(root, 'library.db'))
libraryDb.exec('PRAGMA busy_timeout = 5000;')
const { interrupted } = recoverRunning(db)
seedDemoSource(db)

const sidecar = await createSidecar({
  db,
  libraryDb,
  version: SIDECAR_VERSION,
  onShutdown: () => {
    db.close()
    libraryDb.close()
    release()
    process.exit(0)
  },
})

// 握手行必须是 stdout 首行：主进程读它拿 { port, token }
process.stdout.write(`${JSON.stringify({ ready: true, port: sidecar.port, token: sidecar.token })}\n`)
if (interrupted > 0) console.error(`[crawler] 启动复位：${interrupted} 条 running → interrupted`)

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void sidecar.close().then(() => {
      db.close()
      libraryDb.close()
      release()
      process.exit(0)
    })
  })
}
