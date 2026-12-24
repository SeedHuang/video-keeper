/** 深链 ?id= 解析（TC-039/TC-040）：null、空串、纯空白都当没有目标；其余取 trim 后的值 */
export function parseRecipeId(raw: string | null): string | null {
  if (raw === null) return null
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed
}
