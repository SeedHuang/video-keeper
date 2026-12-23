import { readSource } from '../write.ts'

const SRC = 'packages/protocol/src/errors.json'

type ErrorTable = Record<string, { code: number; message: string }>

function table(): ErrorTable {
  return JSON.parse(readSource(SRC)) as ErrorTable
}

export function renderErrorsTs(): string {
  const lines = Object.entries(table())
    .map(([k, v]) => `  ${k}: { code: ${v.code}, message: '${v.message}' },`)
    .join('\n')
  return `export const KeeperErrorCode = {\n${lines}\n} as const\nexport type KeeperErrorCode = typeof KeeperErrorCode[keyof typeof KeeperErrorCode]\n`
}

export function renderErrorsKt(): string {
  const lines = Object.entries(table())
    .map(([k, v]) => `    ${k}(${v.code}, "${v.message}")`)
    .join(',\n')
  return `package com.keeper.core\n\nenum class KeeperErrors(val code: Int, val message: String) {\n${lines}\n}\n`
}
