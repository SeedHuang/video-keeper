import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, parse } from 'node:path'

export function validateResourceRoot(p: string): { ok: true } | null {
  if (!p || !isAbsolute(p)) return null
  if (p === parse(p).root) return null
  if (p === homedir()) return null
  if (p.toLowerCase().endsWith('\\appdata\\local\\programs\\keeper')) return null
  try {
    if (!statSync(p).isDirectory()) return null
    accessSync(p, constants.W_OK)
  } catch {
    return null
  }
  return { ok: true }
}
