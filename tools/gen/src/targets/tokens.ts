import { readSource } from '../write.ts'

const SRC = 'packages/tokens/src/tokens.json'

function table(): Record<string, string> {
  return JSON.parse(readSource(SRC)) as Record<string, string>
}

/**
 * `ui.*` 是页面设计令牌（见 ui/android/designtoken/index.md）：
 * CSS 变量名去掉 `ui.` 前缀，`ui.line-cyan` → `--line-cyan`，与预览里写的变量名一致。
 */
export function cssVarName(key: string): string {
  return `--${key.replace(/^ui\./, '').replaceAll('.', '-')}`
}

export function renderTokensTs(): string {
  // 值里有单引号（字体栈），用 JSON.stringify 统一转义，避免拼出非法 TS
  const lines = Object.entries(table()).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')
  return `export const tokens = {\n${lines}\n} as const\n`
}

export function renderTokensCss(): string {
  const lines = Object.entries(table())
    .map(([k, v]) => `  ${cssVarName(k)}: ${v};`)
    .join('\n')
  return `:root {\n${lines}\n}\n`
}

export function renderTokensKt(): string {
  const lines = Object.entries(table())
    .map(([k, v]) => `    val ${k.replaceAll('.', '_').replaceAll('-', '_')} = "${v}"`)
    .join('\n')
  return `package com.keeper.core\n\nobject Tokens {\n${lines}\n}\n`
}
