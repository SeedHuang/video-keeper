import type { DatabaseSync } from 'node:sqlite'
import { startServer } from '../../src/main/server/index.ts'
import { registerRoutes } from '../../src/main/server/routes/index.ts'

export async function startTestServer(deps: { root: string; db: DatabaseSync; libraryDb?: DatabaseSync; syncDb?: DatabaseSync }) {
  return startServer({
    port: 0,
    retries: 0,
    register: (app) =>
      registerRoutes(app, { root: deps.root, db: deps.db, libraryDb: deps.libraryDb, syncDb: deps.syncDb }),
  })
}
