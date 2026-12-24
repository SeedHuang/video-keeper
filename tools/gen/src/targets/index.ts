export type GenTarget = 'errors' | 'tokens'

export const OUTPUT_WHITELIST = [
  'packages/protocol/src/generated/errors.generated.ts',
  'packages/tokens/src/generated/tokens.generated.ts',
  'packages/tokens/src/generated/tokens.generated.css',
  'apps/pc/src/renderer/ui/tokens.generated.css',
  'apps/android/app/src/main/java/com/keeper/core/KeeperErrors.kt',
  'apps/android/app/src/main/java/com/keeper/core/Tokens.kt',
] as const

export function assertWhitelisted(path: string): void {
  if (!(OUTPUT_WHITELIST as readonly string[]).includes(path)) {
    throw new Error(`生成路径不在白名单：${path}`)
  }
}
