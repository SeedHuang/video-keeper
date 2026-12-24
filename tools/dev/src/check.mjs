import { spawnSync } from 'node:child_process'

const GENERATED_DIRS = [
  'packages/protocol/src/generated',
  'packages/tokens/src/generated',
  'apps/android/app/src/main/java/com/keeper/core',
  'apps/pc/src/renderer/ui/tokens.generated.css',
]

const STEPS = [
  { name: 'typecheck', cmd: 'pnpm', args: ['-r', 'typecheck'] },
  { name: 'gen-dirty', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true },
  { name: 'gen', cmd: 'pnpm', args: ['gen'] },
  { name: 'gen-diff', cmd: 'git', args: ['diff', '--exit-code', '--', ...GENERATED_DIRS], needsTrackedGenerated: true },
  { name: 'test', cmd: 'pnpm', args: ['-r', 'test'] },
]

function hasTrackedGenerated() {
  const r = spawnSync('git', ['ls-files', ...GENERATED_DIRS], { encoding: 'utf8', shell: process.platform === 'win32' })
  return (r.stdout ?? '').trim().length > 0
}

export function run(steps = STEPS) {
  for (const step of steps) {
    if (step.needsTrackedGenerated && !hasTrackedGenerated()) {
      console.warn(`[check] ${step.name} 跳过：生成物尚未纳入版本控制（git diff 看不到未跟踪文件）`)
      continue
    }
    console.log(`[check] ${step.name} -> ${step.cmd} ${step.args.join(' ')}`)
    const r = spawnSync(step.cmd, step.args, { stdio: 'inherit', shell: process.platform === 'win32' })
    if (r.status !== 0) {
      console.error(`[check] ${step.name} 失败，退出码 ${r.status}`)
      return r.status ?? 1
    }
  }
  console.log('check 全部通过')
  return 0
}

process.exit(run())
