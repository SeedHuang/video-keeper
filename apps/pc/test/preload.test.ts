import test from 'node:test'
import assert from 'node:assert/strict'
import { createKeeperApi } from '../src/preload/index.ts'

const fakeInvoke = async (channel: string, payload?: unknown) => {
  if (channel === 'file:pickRecipeFile') return typeof payload === 'string' ? payload : null
  if (channel === 'window:hide') return undefined
  if (channel === 'window:show') return undefined
  if (channel === 'notify:send') return true
  throw new Error('no channel')
}

test('TC-B3-01 只暴露七组能力（P3 增 shell.openPath 与 library 导入，P5 增 crawler，配方导入增 recipe）', () => {
  const api = createKeeperApi(fakeInvoke)
  assert.deepEqual(Object.keys(api).sort(), ['crawler', 'file', 'library', 'notify', 'recipe', 'shell', 'window'])
})

test('TC-B3-02 不存在的路径返回 null', async () => {
  const api = createKeeperApi(fakeInvoke)
  assert.equal(await api.file.pickRecipeFile(), null)
})

test('TC-B3-03 非法入参与通道异常一律降级而非抛出', async () => {
  const api = createKeeperApi(async () => {
    throw new Error('boom')
  })
  assert.equal(await api.file.pickRecipeFile(), null)
  assert.equal(await api.notify.send({ title: 'a', body: 'b' }), false)
  assert.equal(await api.notify.send({ title: 1, body: 'b' } as never), false)
  await api.window.hide()
  await api.window.show()
})

test('TC-B3-04 不暴露 Node 原生句柄', () => {
  const api = createKeeperApi(fakeInvoke) as unknown as Record<string, unknown>
  for (const k of ['require', 'process', 'ipcRenderer', 'fs']) assert.equal(api[k], undefined)
  for (const group of ['file', 'window', 'notify']) {
    const g = api[group] as Record<string, unknown>
    assert.equal(g.require, undefined)
    assert.equal(g.ipcRenderer, undefined)
  }
})
