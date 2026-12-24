import { renderErrorsKt, renderErrorsTs } from './targets/errors.ts'
import { renderTokensCss, renderTokensKt, renderTokensTs } from './targets/tokens.ts'
import { writeGenerated } from './write.ts'
import type { GenTarget } from './targets/index.ts'

export interface GenResult {
  target: GenTarget
  outputs: string[]
  changed: boolean
}

const ERRORS_SRC = 'packages/protocol/src/errors.json'
const TOKENS_SRC = 'packages/tokens/src/tokens.json'

const ERRORS_TS = 'packages/protocol/src/generated/errors.generated.ts'
const ERRORS_KT = 'apps/android/app/src/main/java/com/keeper/core/KeeperErrors.kt'
const TOKENS_TS = 'packages/tokens/src/generated/tokens.generated.ts'
const TOKENS_CSS = 'packages/tokens/src/generated/tokens.generated.css'
const TOKENS_RENDERER_CSS = 'apps/pc/src/renderer/ui/tokens.generated.css'
const TOKENS_KT = 'apps/android/app/src/main/java/com/keeper/core/Tokens.kt'

export function generate(targets: GenTarget[] = ['errors', 'tokens']): GenResult[] {
  const out: GenResult[] = []
  if (targets.includes('errors')) {
    const a = writeGenerated(ERRORS_TS, ERRORS_SRC, renderErrorsTs())
    const b = writeGenerated(ERRORS_KT, ERRORS_SRC, renderErrorsKt())
    out.push({ target: 'errors', outputs: [ERRORS_TS, ERRORS_KT], changed: a || b })
  }
  if (targets.includes('tokens')) {
    const a = writeGenerated(TOKENS_TS, TOKENS_SRC, renderTokensTs())
    const b = writeGenerated(TOKENS_CSS, TOKENS_SRC, renderTokensCss(), '/*')
    // renderer 用同一份令牌：页面只 link 这个生成物，不手写颜色
    const d = writeGenerated(TOKENS_RENDERER_CSS, TOKENS_SRC, renderTokensCss(), '/*')
    const c = writeGenerated(TOKENS_KT, TOKENS_SRC, renderTokensKt())
    out.push({ target: 'tokens', outputs: [TOKENS_TS, TOKENS_CSS, TOKENS_RENDERER_CSS, TOKENS_KT], changed: a || b || c || d })
  }
  return out
}

if (process.argv[1]?.endsWith('index.ts')) {
  const results = generate()
  for (const r of results) {
    console.log(`[gen] ${r.target} changed=${r.changed} outputs=${r.outputs.length}`)
  }
}
