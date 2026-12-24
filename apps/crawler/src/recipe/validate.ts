import { syntaxIssue, type RecipeIssue } from './errors.ts'
import { parseYamlSubset } from './parse.ts'
import { validateRecipe, type Recipe } from './schema.ts'

export type RecipeCheck = { ok: true; recipe: Recipe; json: string } | { ok: false; errors: RecipeIssue[] }

/** 第二层：结构校验；输入已是对象（来自 JSON 或已解析的 YAML） */
export function checkRecipeObject(input: unknown): RecipeCheck {
  const result = validateRecipe(input)
  if (!result.ok) return { ok: false, errors: result.errors }
  return { ok: true, recipe: result.recipe, json: JSON.stringify(result.recipe) }
}

/** 两层校验：YAML 解析（给行号/列号）→ 结构校验（给键路径） */
export function checkRecipeText(text: string): RecipeCheck {
  const parsed = parseYamlSubset(text)
  if (!parsed.ok) {
    return { ok: false, errors: [syntaxIssue(parsed.issue.line, parsed.issue.column, parsed.issue.reason)] }
  }
  return checkRecipeObject(parsed.value)
}

/** 配方入库只存规范化 JSON，不存原始 YAML */
export function canonicalRecipeJson(recipe: Recipe): string {
  return JSON.stringify(recipe)
}
