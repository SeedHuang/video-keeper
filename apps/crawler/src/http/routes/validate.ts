import { getSourceRow, parseRecipeRow } from '../../db/sources.ts'
import { normalizeFromRender } from '../../engine/browser.ts'
import { dryRun } from '../../engine/runner.ts'
import { isRecipeV2, type Recipe, type RecipeV2 } from '../../recipe/schema.ts'
import { checkRecipeObject, checkRecipeText } from '../../recipe/validate.ts'
import { errorReply, type EngineDeps, type Route } from '../types.ts'

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** 干跑：带 / 不带 `yaml` 是同一接口、同一 `draftId` 池（Q-1 强制） */
export function validateRoute(engine: EngineDeps): Route {
  return {
    method: 'POST',
    path: '/sources/validate',
    handler: async (ctx) => {
      const body = asRecord(ctx.body)
      const url = typeof body.url === 'string' ? body.url : ''
      const sourceId = typeof body.sourceId === 'string' ? body.sourceId : null

      let recipe: Recipe | RecipeV2 | null = null
      let recipeErrors: unknown[] = []
      let recipeVersion = 0

      if (typeof body.yaml === 'string') {
        const checked = checkRecipeText(body.yaml)
        if (checked.ok) recipe = checked.recipe
        else recipeErrors = checked.errors
      } else if (body.json !== undefined) {
        const checked = checkRecipeObject(body.json)
        if (checked.ok) recipe = checked.recipe
        else recipeErrors = checked.errors
      } else if (sourceId) {
        const row = getSourceRow(ctx.db, sourceId)
        if (!row) return errorReply(404, 'not_found', `配方不存在：${sourceId}`)
        recipe = parseRecipeRow(row)
        recipeVersion = row.version
      } else {
        return errorReply(422, 'E_RECIPE_INVALID', '必须给 sourceId 或 yaml')
      }

      if (!recipe) {
        return {
          status: 200,
          body: {
            ok: false,
            itemCount: 0,
            samples: [],
            selectorErrors: [],
            fieldErrors: [],
            recipeErrors,
          },
        }
      }

      // v2 的 browser 配方走渲染通道（S-18）：桥的失败码原样透传，不吞成 E_INTERNAL
      if (isRecipeV2(recipe) && recipe.engine.type === 'browser') {
        const render = engine.render
        if (!render) return errorReply(415, 'E_UNSUPPORTED', '渲染通道未启动')
        const outcome = await render(recipe, url)
        if (!outcome.ok) {
          return {
            status: 200,
            body: { ok: false, itemCount: 0, samples: [], selectorErrors: [], fieldErrors: [outcome.message], recipeErrors: [], renderCode: outcome.code },
          }
        }
        return {
          status: 200,
          body: { ok: true, itemCount: 1, samples: [], selectorErrors: [], fieldErrors: [], recipeErrors: [], normalized: normalizeFromRender(recipe, outcome) },
        }
      }

      // 干跑这条路径仍只吃 v1 形态（list）：v1 的 browser 没有 wait，继续按不支持处理
      const dryRunRecipe = recipe as Recipe
      if (dryRunRecipe.engine === 'browser') {
        return errorReply(415, 'E_UNSUPPORTED', 'browser 引擎尚未实装，请改用 http')
      }
      if (!/^https?:\/\//.test(url)) {
        return errorReply(400, 'bad_request', '入口必须是 http / https')
      }

      const result = await dryRun({ recipe: dryRunRecipe, url, fetch: engine.fetch, timeoutMs: engine.dryRunTimeoutMs })
      const draftId = engine.drafts.put({ sourceId, url, recipeVersion })

      return {
        status: 200,
        body: {
          ok: result.ok,
          itemCount: result.itemCount,
          samples: result.samples,
          selectorErrors: result.selectorErrors,
          fieldErrors: result.fieldErrors,
          recipeErrors: [],
          draftId,
        },
      }
    },
  }
}
