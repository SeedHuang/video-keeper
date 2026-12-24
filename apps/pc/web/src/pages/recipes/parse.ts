/**
 * 深链 ?id= 解析（TC-039/TC-040，R-24）：null、空串、纯空白都视为「无深链目标」——`?id=` 空串当 null 处理，
 * 不把 '' 当合法 id（testcase.md:755 开发建议）；其余取 trim 后的值。
 */
export function parseRecipeId(raw: string | null): string | null {
  if (raw === null) return null
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed
}
