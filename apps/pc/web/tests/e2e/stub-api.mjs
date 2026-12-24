import { createServer } from 'node:http'

/** completed 可在用例中通过 POST /__e2e/state 切换 */
const state = { completed: true }

const server = createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-headers', 'x-keeper-token,content-type')
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }

  const url = (req.url ?? '/').split('?')[0]
  res.setHeader('content-type', 'application/json')

  if (url === '/__e2e/health') { res.end('{"ok":true}'); return }
  if (url === '/__e2e/state') {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      try { state.completed = Boolean(JSON.parse(body || '{}').completed) } catch { /* 保持原值 */ }
      res.end(JSON.stringify(state))
    })
    return
  }
  if (url === '/api/onboarding/state') { res.end(JSON.stringify({ completed: state.completed, step: 1 })); return }
  if (url === '/api/library/summary') {
    res.end(JSON.stringify({ usedBytes: 0, reclaimableBytes: 0, ipCount: 0, fileCount: 0 }))
    return
  }
  if (url === '/api/config') { res.end(JSON.stringify({ resourceRoot: 'D:/e2e-media' })); return }
  if (url === '/api/devices') { res.end(JSON.stringify({ items: [] })); return }
  if (url === '/api/auth/session') { res.end(JSON.stringify({ items: [] })); return }
  res.end(JSON.stringify({ items: [] }))
})

server.listen(7311, '127.0.0.1', () => console.log('[stub-api] http://127.0.0.1:7311'))
