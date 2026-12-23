/**
 * 白名单是固定项，不可编辑：改动会直接破坏手机的同步假设（servcies/pc/config/index.md:72）。
 * 全仓只有这一处定义，资源库与 P4 的同步服务都读它。
 */
export const WHITELIST = [
  'media/video',
  'media/audio',
  'media/subtitles',
  'ipinfo/images',
  'ipinfo/data',
  'config',
] as const

export function getWhitelist(): readonly string[] {
  return [...WHITELIST]
}
