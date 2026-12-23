import { execFileSync } from 'node:child_process'
import { rmSync, existsSync } from 'node:fs'

const TARGETS = ['dist', 'out', 'node_modules/.cache']

function trackedFiles() {
  try {
    return new Set(
      execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').map(s => s.trim()).filter(Boolean),
    )
  } catch {
    return new Set()
  }
}

const tracked = trackedFiles()
let removed = 0
for (const t of TARGETS) {
  if (!existsSync(t)) continue
  if ([...tracked].some(f => f.startsWith(`${t}/`))) {
    console.error(`[clean] 跳过 ${t}：含被 git 跟踪的文件`)
    continue
  }
  rmSync(t, { recursive: true, force: true })
  removed += 1
}
console.log(`[clean] 已清理 ${removed} 个产物目录`)
