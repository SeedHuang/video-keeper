import { getSourceRow, parseRecipeRow } from '../../db/sources.ts'
import { dryRun } from '../../engine/runner.ts'
import type { Recipe, RecipeV2 } from '../../recipe/schema.ts'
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

      // 干跑这条路径仍只吃 v1 形态（list）：v2 的 entry / 对象 engine 由 B2 接入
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
