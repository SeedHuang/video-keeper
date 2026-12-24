/** 配方校验统一错误码与错误项形状：结构错给 `keyPath`，语法错给 `line`/`column` */
export const E_RECIPE_INVALID = 'E_RECIPE_INVALID'

export interface RecipeIssue {
  code: typeof E_RECIPE_INVALID
  /** 结构错的键路径，如 `fields.title.selector` */
  keyPath?: string
  /** 语法错的行号（从 1 起） */
  line?: number
  /** 语法错的列号（从 1 起） */
  column?: number
  message: string
}

export function keyIssue(keyPath: string, message: string): RecipeIssue {
  return { code: E_RECIPE_INVALID, keyPath, message }
}

export function syntaxIssue(line: number, column: number, message: string): RecipeIssue {
  return { code: E_RECIPE_INVALID, line, column, message }
}
