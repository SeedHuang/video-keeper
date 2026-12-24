import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderBridge, type Renderer } from '../../pc/src/main/crawler/render-bridge.ts'
import { createRender } from '../src/engine/browser.ts'
import { createRenderFetchJson } from '../src/http/server.ts'
import type { RecipeV2 } from '../src/recipe/schema.ts'

/**
 * 接缝用例：真 `createRenderBridge`（fake Renderer）+ 真 `createRender` / `runBrowser` 走真 http。
 * 两侧各自手拼 JSON 的用例改键名仍会全绿，这一条才盯「桥 ↔ sidecar 的接口约定」本身。
 */
const DETAIL_URL = 'https://movie.example.test/subject/1292052/'

const recipe: RecipeV2 = {
  id: 'seam',
  name: '接缝',
  engine: { type: 'browser', wait: { selector: '#info', timeoutMs: 1000 } },
  entry: { detail: { url: '{{url}}' } },
  fields: { title: { from: 'css', selector: 'h1 span' } },
  normalize: { target: 'auto' },
}

function waitRecipe(timeoutMs: number): RecipeV2 {
  return { ...recipe, engine: { type: 'browser', wait: { selector: '#info', timeoutMs } } }
}

function depsFor(endpoint: string, token: string) {
  return { endpoint, token, fetchJson: createRenderFetchJson() }
}

function rendererOf(over: Partial<Renderer> = {}): Renderer {
  return {
    load: async (url) => ({ finalUrl: url, title: '豆瓣电影' }),
    eval: async () => ({ title: ['肖申克的救赎'] }),
    dispose: async () => {},
    ...over,
  }
}

test('P5.1 TC-B1-09 bridge seam end to end', async (t) => {
  await t.test('bridge seam success: v2 recipe renders through the real bridge', async () => {
    const bridge = await createRenderBridge({ renderer: rendererOf() })
    try {
      const out = await createRender(depsFor(bridge.endpoint, bridge.token))(recipe, DETAIL_URL)
      assert.equal(out.ok, true, 'bridge seam success: 桥与 sidecar 的接口对得上')
      if (!out.ok) return
      assert.deepEqual(out.raw, { title: ['肖申克的救赎'] }, 'raw 有值')
      assert.equal(out.finalUrl, DETAIL_URL, 'finalUrl 原样回报')
      assert.equal(typeof out.durationMs, 'number', 'durationMs 是数字')
      assert.ok(out.durationMs >= 0, 'durationMs 合理（非负）')
      // `queuedMs` 是 `Date.now()` 差值：并发跑测时事件循环被占，单请求也可能记到 1–2ms
      assert.equal(typeof out.queuedMs, 'number', 'queuedMs 是数字')
      assert.ok((out.queuedMs ?? 0) >= 0 && (out.queuedMs ?? 0) < 50, '单请求排队时延可忽略')
    } finally {
      await bridge.close()
    }
  })

  await t.test('bridge seam 401: wrong token is unauthorized, not a generic failure', async () => {
    let renders = 0
    const bridge = await createRenderBridge({
      renderer: rendererOf({
        load: async (url) => {
          renders += 1
          return { finalUrl: url, title: '豆瓣电影' }
        },
      }),
    })
    try {
      const out = await createRender(depsFor(bridge.endpoint, 'wrong-token'))(recipe, DETAIL_URL)
      assert.equal(out.ok, false, 'bridge seam 401: 错 token 必须失败')
      // 实现实际分类：桥回 401 + { error: 'E_RENDER_UNAUTHORIZED' }，runBrowser 按状态码归到 E_RENDER_UNAUTHORIZED
      if (!out.ok) assert.equal(out.code, 'E_RENDER_UNAUTHORIZED', '401 的 code 是 E_RENDER_UNAUTHORIZED')
      assert.equal(renders, 0, '鉴权失败一次渲染都不发起')
    } finally {
      await bridge.close()
    }
  })

  await t.test('bridge seam 400: bad request body surfaces bridge code', async () => {
    let renders = 0
    const bridge = await createRenderBridge({
      renderer: rendererOf({
        load: async (url) => {
          renders += 1
          return { finalUrl: url, title: '豆瓣电影' }
        },
      }),
    })
    try {
      const bad: RecipeV2 = { ...recipe, engine: { type: 'browser', wait: { selector: '', timeoutMs: 1000 } } }
      const out = await createRender(depsFor(bridge.endpoint, bridge.token))(bad, DETAIL_URL)
      assert.equal(out.ok, false, 'bridge seam 400: 坏请求体必须是可读失败')
      // 实现实际分类：桥回 400 + { ok:false, code:'E_RENDER_BAD_REQUEST' }，runBrowser 原样透出 body.code
      if (!out.ok) assert.equal(out.code, 'E_RENDER_BAD_REQUEST', '400 的 code 原样透出')
      assert.equal(renders, 0, '入参校验失败不新建窗口')
    } finally {
      await bridge.close()
    }
  })

  await t.test('bridge seam timeout: hung load times out as E_RENDER_TIMEOUT', async () => {
    const bridge = await createRenderBridge({
      renderer: rendererOf({ load: () => new Promise<never>(() => {}) }),
      pageTimeoutMs: 200,
    })
    try {
      const out = await createRender(depsFor(bridge.endpoint, bridge.token))(waitRecipe(100), DETAIL_URL)
      assert.equal(out.ok, false, 'bridge seam timeout: 卡住的渲染必须超时')
      if (!out.ok) assert.equal(out.code, 'E_RENDER_TIMEOUT', '超时的 code 是 E_RENDER_TIMEOUT')
    } finally {
      await bridge.close()
    }
  })

  await t.test('bridge seam timeout: hung eval also timed out (C 回归网)', async () => {
    const bridge = await createRenderBridge({
      renderer: rendererOf({ eval: () => new Promise<never>(() => {}) }),
      pageTimeoutMs: 200,
    })
    try {
      const at = Date.now()
      const out = await createRender(depsFor(bridge.endpoint, bridge.token))(waitRecipe(100), DETAIL_URL)
      const elapsed = Date.now() - at
      assert.equal(out.ok, false, 'bridge seam timeout: 卡死的 eval 必须超时')
      if (!out.ok) assert.equal(out.code, 'E_RENDER_TIMEOUT', 'eval 挂死也归 E_RENDER_TIMEOUT')
      assert.ok(elapsed < 3000, `在硬 deadline 内回包（实际 ${elapsed}ms）`)
    } finally {
      await bridge.close()
    }
  })
})
