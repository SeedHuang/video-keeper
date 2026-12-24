import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { createKeeperApi, notifyDrop } from './index.ts'

/** 唯一暴露面：`window.keeper`。preload 跑在渲染进程之前，这里不碰业务逻辑 */
const keeper = createKeeperApi((channel, ...args) => ipcRenderer.invoke(channel, ...args))

contextBridge.exposeInMainWorld('keeper', keeper)

// 拖入文件：`File.path` 在 Electron 32+ 已移除，只能在 preload 用 webUtils 换真实路径
window.addEventListener('dragover', (event) => event.preventDefault())
window.addEventListener('drop', (event) => {
  event.preventDefault()
  const files = [...(event.dataTransfer?.files ?? [])]
  const paths = files.map((file) => webUtils.getPathForFile(file)).filter((path) => path !== '')
  if (paths.length === 0) return
  void keeper.library.importFiles(paths).then((result) => notifyDrop(result))
})
