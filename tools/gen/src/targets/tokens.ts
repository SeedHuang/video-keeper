import { readSource } from '../write.ts'

const SRC = 'packages/tokens/src/tokens.json'

function table(): Record<string, string> {
  return JSON.parse(readSource(SRC)) as Record<string, string>
}

export function renderTokensTs(): string {
  const lines = Object.entries(table()).map(([k, v]) => `  '${k}': '${v}',`).join('\n')
  return `export const tokens = {\n${lines}\n} as const\n`
}

export function renderTokensCss(): string {
  const lines = Object.entries(table())
    .map(([k, v]) => `  --${k.replaceAll('.', '-')}: ${v};`)
    .join('\n')
  return `:root {\n${lines}\n}\n`
}

export function renderTokensKt(): string {
  const lines = Object.entries(table())
    .map(([k, v]) => `    val ${k.replaceAll('.', '_')} = "${v}"`)
    .join('\n')
  return `package com.keeper.core\n\nobject Tokens {\n${lines}\n}\n`
}
