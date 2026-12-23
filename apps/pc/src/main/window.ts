import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { shouldQuitOnClose, type ShellState } from './shell-state.ts'

export type { ShellState } from './shell-state.ts'
export { shouldQuitOnClose } from './shell-state.ts'

export function createMainWindow(state: ShellState): BrowserWindow {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  win.on('close', (event) => {
    if (!shouldQuitOnClose(state)) {
      event.preventDefault()
      win.hide()
    }
  })

  win.once('ready-to-show', () => win.show())
  return win
}
