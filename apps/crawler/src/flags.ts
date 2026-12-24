/** S-05 回滚开关：只读环境变量，`0` 时 v2 分支关闭 */
export function isRecipeV2Enabled(): boolean {
  return process.env.KEEPER_RECIPE_V2 !== '0'
}

/** S-17 回滚开关：`0` 时 browser 配方恢复 415 */
export function isBrowserEngineEnabled(): boolean {
  return process.env.KEEPER_BROWSER_ENGINE !== '0'
}
