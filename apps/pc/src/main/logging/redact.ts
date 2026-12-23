const SENSITIVE = /^(token|secret|password|cookie|authorization)$/i
const INLINE = /\b(token|secret|password|cookie|authorization)=([^\s&"']+)/gi

export function redact(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(INLINE, (_m, k: string) => `${k}=***`)
  if (value instanceof Error) return { name: value.name, message: redact(value.message) }
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE.test(k) ? '***' : redact(v)
    }
    return out
  }
  return value
}
