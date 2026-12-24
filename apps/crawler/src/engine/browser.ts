import { normalizeRecipe, readFieldValues, type NormalizedRecipe } from '../recipe/normalize.ts'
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
        label: field.label ?? null,
        split: field.split ?? null,
        selector: field.selector ?? null,
        attr: field.attr ?? null,
        list: field.list === true,
        transforms: field.transforms ?? [],
        sources: field.sources ?? [],
        scope: field.scopeList ?? null,
      },
    ]),
  )
  return `(() => {
  const FIELDS = ${JSON.stringify(fields)};
  const textOf = (node) => (node.textContent === null || node.textContent === undefined ? '' : String(node.textContent)).replace(/\\s+/g, ' ').trim();
  const read = (selector, attr) => {
    const nodes = Array.from(document.querySelectorAll(selector));
    const values = nodes.map((n) => (attr === null ? n.textContent : n.getAttribute(attr)));
    return values.map((v) => (v === null ? '' : String(v).trim())).filter((v) => v !== '');
  };
  // 行对象：行整体文本登记在 scope.item 名下，行内元素按 class 名登记（'.name' → row.name），
  // 这样 normalize 的行级分支（row[key] / row[value] / row[where.scope]）才取得到值。
  // 行内找不到 key 对应的元素时**不兜整行文本**：那是脏值，交给 buildFields 报「行内找不到 key」
  const readRows = (scope) => Array.from(document.querySelectorAll(scope.selector)).map((rowNode) => {
    const row = {};
    const put = (name, value) => {
      if (typeof name === 'string' && name !== '' && row[name] === undefined) row[name] = value;
    };
    const register = (node) => {
      const classes = node.classList === undefined || node.classList === null ? [] : Array.from(node.classList);
      const value = textOf(node);
      for (const name of classes) put(name, value);
    };
    register(rowNode);
    Array.from(rowNode.querySelectorAll('*')).forEach(register);
    put(scope.item, textOf(rowNode));
    return row;
  });
  // from=label：按 #info .pl 的标签文本（导演 / 主演 …）取同字段 .attrs 的值。
  // 优先取可见链接（隐藏的「更多」项与 more-attrs 按钮都不是取值），没有链接再退回整段文本按 split 切。
  const readLabel = (label, split) => {
    const pls = Array.from(document.querySelectorAll('#info .pl')).filter(
      (n) => textOf(n).replace(/[:：]\\s*$/, '') === label,
    );
    if (pls.length === 0) return [];
    const holder = pls[0].parentElement;
    if (holder === null) return [];
    const attrs = holder.querySelector('.attrs');
    if (attrs === null) return [];
    const links = Array.from(attrs.querySelectorAll('a:not(.more-attrs)')).filter((a) => a.offsetParent !== null);
    if (links.length > 0) return links.map((a) => textOf(a)).map((s) => s.trim()).filter((s) => s !== '');
    const text = textOf(attrs).replace(/更多\\.{3}\\s*$/, '');
    const parts = split === null || split === '' ? [text] : text.split(split);
    return parts.map((s) => s.trim()).filter((s) => s !== '');
  };
  const out = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    if (field.from === 'label' && field.label !== null) {
      out[key] = readLabel(field.label, field.split);
      if (field.scope !== null) out[field.scope.selector] = readRows(field.scope);
      continue;
    }
    const selectors = (field.sources.length > 0 ? field.sources.map((s) => s.selector) : [field.selector]).filter((s) => typeof s === 'string' && s !== '');
    out[key] = selectors.flatMap((selector) => read(selector, field.attr));
    if (field.scope !== null) out[field.scope.selector] = readRows(field.scope);
  }
  return out;
})()`
}

export type RenderOutcome =
  | { ok: true; raw: Record<string, unknown>; finalUrl: string; durationMs: number; queuedMs?: number }
  | { ok: false; code: string; message: string }

/** `AbortSignal` 到点抛的 DOMException 不是 `Error` 子类：只按 `name` 判，不看 instanceof */
function abortNameOf(err: unknown): string {
  const nameOf = (node: unknown): string => (typeof node === 'object' && node !== null ? String((node as { name?: unknown }).name ?? '') : '')
  // undici 在部分路径上把 abort 包成 `TypeError: fetch failed`，真正的中止原因在 `cause` 里
  const names = [nameOf(err), nameOf((err as { cause?: unknown } | null)?.cause)]
  return names.find((name) => name === 'AbortError' || name === 'TimeoutError') ?? ''
}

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
    // 出网口到点掐断：`AbortSignal.timeout` 抛 TimeoutError、手动 abort 抛 AbortError，两者都算超时
    const aborted = abortNameOf(err) !== ''
    const code = aborted || Date.now() - at >= timeoutMs ? 'E_RENDER_TIMEOUT' : 'E_RENDER_FAILED'
    return { ok: false, code, message: (err as Error).message }
  }
  const text = await res.text()
  let body: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('响应体不是键值映射')
    body = parsed as Record<string, unknown>
  } catch {
    // 桥回了 HTML / 空体：给可读原因，不落成 500 E_INTERNAL
    const trimmed = text.trim()
    const head = trimmed.slice(0, 80)
    const what = trimmed === '' ? '空响应体' : `不是 JSON（${head}${trimmed.length > head.length ? '…' : ''}）`
    return { ok: false, code: 'E_RENDER_FAILED', message: `渲染桥响应${what}（HTTP ${res.status}）` }
  }
  if (res.status === 401) return { ok: false, code: 'E_RENDER_UNAUTHORIZED', message: '渲染桥鉴权失败' }
  if (body.ok !== true) return { ok: false, code: String(body.code ?? 'E_RENDER_FAILED'), message: String(body.message ?? '') }
  return {
    ok: true,
    raw: (body.result ?? {}) as Record<string, unknown>,
    finalUrl: String(body.finalUrl ?? ''),
    durationMs: Number(body.durationMs ?? 0),
    queuedMs: Number(body.queuedMs ?? 0),
  }
}

/** S-19：每个字段键必现；取到给 `value`，列表给 `count` + `sample`（≤3），没取到给 `value: null` 并补带 `keyPath` 的原因 */
export function buildFields(recipe: RecipeV2, raw: Record<string, unknown>): { fields: Record<string, unknown>; fieldErrors: string[] } {
  const fields: Record<string, unknown> = {}
  const fieldErrors: string[] = []
  for (const [key, field] of Object.entries(recipe.fields)) {
    const values = readFieldValues(field, raw, key)
    if (values.length === 0) {
      fields[key] = { value: null }
      const scope = field.scopeList
      const where = scope
        ? `行内找不到 ${field.key ?? scope.item}（scopeList.selector=${scope.selector}）`
        : `没有取到值（selector=${field.selector ?? field.sources?.[0]?.selector ?? ''}）`
      fieldErrors.push(`fields.${key}：${where}`)
    } else if (values.length === 1 && !field.list && !field.scopeList) {
      fields[key] = { value: values[0] }
    } else {
      fields[key] = { count: values.length, sample: values.slice(0, 3) }
    }
  }
  return { fields, fieldErrors }
}

export type RenderLike = (recipe: RecipeV2, url: string) => Promise<RenderOutcome>

export function createRender(deps: BrowserEngineDeps): RenderLike {
  return (recipe, url) => runBrowser(deps, url, recipe, recipe.engine.type === 'browser' ? recipe.engine.wait.timeoutMs : 20000)
}

export function normalizeFromRender(recipe: RecipeV2, outcome: Extract<RenderOutcome, { ok: true }>): NormalizedRecipe {
  return normalizeRecipe(recipe, outcome.raw)
}
