const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

// 沙箱化 preload 必须是「单文件 + CommonJS」：Electron 的沙箱 require 只支持
// electron/events/timers/url，不能 require 相对模块，所以这里把已编译的
// dist/preload/{index,entry}.js 合成一个 entry.cjs（只保留 electron 依赖）。
const appDir = join(__dirname, '..')
const srcDir = join(appDir, 'dist', 'preload')
const outDir = join(appDir, 'dist', 'preload-cjs')

const indexCode = readFileSync(join(srcDir, 'index.js'), 'utf8').replace(/^export\s+/gm, '')
const entryCode = readFileSync(join(srcDir, 'entry.js'), 'utf8')
  .replace(
    /^import\s+\{[^}]*\}\s+from\s+['"]electron['"];?$/gm,
    "const { contextBridge, ipcRenderer, webUtils } = require('electron')",
  )
  .replace(/^import\s+\{[^}]*\}\s+from\s+['"]\.\/index\.js['"];?$/gm, '')

const combined = [indexCode, entryCode].join('\n')
if (/^\s*(import|export)\s/m.test(combined)) {
  throw new Error('preload 单文件打包失败：仍有 ESM 语句，请检查 dist/preload 产物')
}
if (combined.includes("./index.js'")) {
  throw new Error('preload 单文件打包失败：仍残留相对 require')
}

mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'entry.cjs'), `'use strict'\n${combined}`)
console.log('[preload] dist/preload-cjs/entry.cjs')
