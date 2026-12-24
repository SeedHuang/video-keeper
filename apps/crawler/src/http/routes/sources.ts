import {
  deleteSource,
  engineNameOf,
  findSourceIdInsensitive,
  getSourceRow,
  insertSource,
  listSources,
  parseRecipeRow,
  updateSource,
} from '../../db/sources.ts'
import { E_RECIPE_INVALID } from '../../recipe/errors.ts'
import { canonicalRecipeJson, checkRecipeObject, checkRecipeText, renderRecipeYaml } from '../../recipe/validate.ts'
import { isRecipeV2, type Recipe, type RecipeV2 } from '../../recipe/schema.ts'
import { errorReply, type HttpReply, type Route } from '../types.ts'

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** 请求体既可能是 yaml 文本，也可能是已解析的 json 对象 */
function readRecipe(body: Record<string, unknown>): { recipe: Recipe | RecipeV2; json: string } | { errors: unknown } {
  if (typeof body.yaml === 'string') {
    const checked = checkRecipeText(body.yaml)
    return checked.ok ? { recipe: checked.recipe, json: checked.json } : { errors: checked.errors }
  }
  if (body.json !== undefined) {
    const checked = checkRecipeObject(body.json)
    return checked.ok ? { recipe: checked.recipe, json: checked.json } : { errors: checked.errors }
  }
  return { errors: [{ code: E_RECIPE_INVALID, keyPath: 'yaml', message: '请求体必须带 yaml 或 json' }] }
}

function isRecipeOk(
  v: { recipe: Recipe | RecipeV2; json: string } | { errors: unknown },
): v is { recipe: Recipe | RecipeV2; json: string } {
  return 'recipe' in v
}

function invalid(errors: unknown): HttpReply {
  return { status: 422, body: { error: E_RECIPE_INVALID, message: '配方格式不正确', errors } }
}

/** 从原始 YAML 里先抠出 id：用于「大小写不同的重复 id 也要 409」 */
function peekRecipeId(body: Record<string, unknown>): string | null {
  if (typeof body.yaml === 'string') {
    const m = /^id\s*:\s*"?([^"\n]+)"?\s*$/m.exec(body.yaml)
    return m ? m[1].trim() : null
  }
  const json = asRecord(body.json)
  return typeof json.id === 'string' ? json.id : null
}

export function sourceRoutes(): Route[] {
  return [
    {
      method: 'GET',
      path: '/sources',
      handler: (ctx) => ({
        status: 200,
        body: { items: listSources(ctx.db, { enabledOnly: ctx.query.get('enabled') === '1' }) },
      }),
    },
    {
      method: 'GET',
      path: '/sources/:id',
      handler: (ctx) => {
        const row = getSourceRow(ctx.db, ctx.params.id)
        if (!row) return errorReply(404, 'not_found', `配方不存在：${ctx.params.id}`)
        const recipe = parseRecipeRow(row)
        return {
          status: 200,
          body: {
            id: row.id,
            name: row.name,
            engine: engineNameOf(recipe),
            form: isRecipeV2(recipe) ? 'v2' : 'v1',
            enabled: row.enabled === 1,
            match: recipe.match ?? null,
            version: row.version,
            yaml: renderRecipeYaml(recipe),
          },
        }
      },
    },
    {
      method: 'POST',
      path: '/sources',
      handler: (ctx) => {
        const body = asRecord(ctx.body)
        const peeked = peekRecipeId(body)
        if (peeked && findSourceIdInsensitive(ctx.db, peeked)) {
          return errorReply(409, 'E_SOURCE_EXISTS', `同名配方已存在：${peeked}`)
        }
        const parsed = readRecipe(body)
        if (!isRecipeOk(parsed)) return invalid(parsed.errors)
        if (findSourceIdInsensitive(ctx.db, parsed.recipe.id)) {
          return errorReply(409, 'E_SOURCE_EXISTS', `同名配方已存在：${parsed.recipe.id}`)
        }
        insertSource(ctx.db, parsed.recipe, canonicalRecipeJson(parsed.recipe), body.enabled !== false, ctx.now())
        return { status: 200, body: { id: parsed.recipe.id, version: 1 } }
      },
    },
    {
      method: 'PUT',
      path: '/sources/:id',
      handler: (ctx) => {
        const body = asRecord(ctx.body)
        const current = getSourceRow(ctx.db, ctx.params.id)
        if (!current) return errorReply(404, 'not_found', `配方不存在：${ctx.params.id}`)

        const baseVersion = body.baseVersion
        if (typeof baseVersion !== 'number' || !Number.isFinite(baseVersion)) {
          return errorReply(400, 'bad_request', 'baseVersion 必须是数字')
        }
        const parsed = readRecipe(body)
        if (!isRecipeOk(parsed)) return invalid(parsed.errors)
        if (parsed.recipe.id !== ctx.params.id) {
          return errorReply(400, 'bad_request', `配方 id 只读，不能从 ${ctx.params.id} 改成 ${parsed.recipe.id}`)
        }
        if (baseVersion !== current.version) {
          return errorReply(409, 'E_SOURCE_STALE', `配方已被改动（当前 v${current.version}），请刷新后重试`)
        }
        const version = updateSource(
          ctx.db,
          ctx.params.id,
          parsed.recipe,
          canonicalRecipeJson(parsed.recipe),
          typeof body.enabled === 'boolean' ? body.enabled : undefined,
          ctx.now(),
        )
        return { status: 200, body: { id: ctx.params.id, version } }
      },
    },
    {
      method: 'DELETE',
      path: '/sources/:id',
      handler: (ctx) => {
        // 不级联：crawl_job / crawl_result 行数不变，运行中任务用快照跑完
        if (!deleteSource(ctx.db, ctx.params.id)) {
          return errorReply(404, 'not_found', `配方不存在：${ctx.params.id}`)
        }
        return { status: 200, body: { deleted: true } }
      },
    },
  ]
}
