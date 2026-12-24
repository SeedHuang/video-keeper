import { normalizeRecipe, type NormalizedRecipe } from '../recipe/normalize.ts'
import type { RecipeV2 } from '../recipe/schema.ts'

export interface BrowserEngineDeps {
  endpoint: string
  token: string
  fetchJson: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text(): Promise<string> }>
}

/** S-18：只拼常量骨架，选择器/标签一律 JSON.stringify 插值，不做字符串拼接 */
export function compileRecipeScript(recipe: RecipeV2): string {
  const fields = Object.fromEntries(
    Object.entries(recipe.fields).map(([key, field]) => [
      key,
      {
        from: field.from,
        selector: field.selector ?? null,
        attr: field.attr ?? null,
        list: field.list === true,
        transforms: field.transforms ?? [],
        sources: field.sources ?? [],
      },
    ]),
  )
  return `(() => {
  const FIELDS = ${JSON.stringify(fields)};
  const read = (selector, attr) => {
    const nodes = Array.from(document.querySelectorAll(selector));
    const values = nodes.map((n) => (attr === null ? n.textContent : n.getAttribute(attr)));
    return values.map((v) => (v === null ? '' : String(v).trim())).filter((v) => v !== '');
  };
  const out = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    const selectors = field.sources.length > 0 ? field.sources.map((s) => s.selector) : [field.selector];
    out[key] = selectors.flatMap((selector) => read(selector, field.attr));
  }
  return out;
})()`
}

export type RenderOutcome =
  | { ok: true; raw: Record<string, unknown>; finalUrl: string; durationMs: number }
  | { ok: false; code: string; message: string }

export async function runBrowser(deps: BrowserEngineDeps, url: string, recipe: RecipeV2, timeoutMs: number): Promise<RenderOutcome> {
  if (recipe.engine.type !== 'browser') return { ok: false, code: 'E_RENDER_FAILED', message: '配方不是 browser 引擎' }
  const at = Date.now()
  let res: { status: number; text(): Promise<string> }
  try {
    res = await deps.fetchJson(`${deps.endpoint}/render`, {
      method: 'POST',
      headers: { authorization: `Bearer ${deps.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ url, wait: recipe.engine.wait, script: compileRecipeScript(recipe) }),
    })
  } catch (err) {
    const code = Date.now() - at >= timeoutMs ? 'E_RENDER_TIMEOUT' : 'E_RENDER_FAILED'
    return { ok: false, code, message: (err as Error).message }
  }
  const body = JSON.parse(await res.text()) as Record<string, unknown>
  if (res.status === 401) return { ok: false, code: 'E_RENDER_UNAUTHORIZED', message: '渲染桥鉴权失败' }
  if (body.ok !== true) return { ok: false, code: String(body.code ?? 'E_RENDER_FAILED'), message: String(body.message ?? '') }
  return {
    ok: true,
    raw: (body.result ?? {}) as Record<string, unknown>,
    finalUrl: String(body.finalUrl ?? ''),
    durationMs: Number(body.durationMs ?? 0),
  }
}

export type RenderLike = (recipe: RecipeV2, url: string) => Promise<RenderOutcome>

export function createRender(deps: BrowserEngineDeps): RenderLike {
  return (recipe, url) => runBrowser(deps, url, recipe, recipe.engine.type === 'browser' ? recipe.engine.wait.timeoutMs : 20000)
}

export function normalizeFromRender(recipe: RecipeV2, outcome: Extract<RenderOutcome, { ok: true }>): NormalizedRecipe {
  return normalizeRecipe(recipe, outcome.raw)
}
