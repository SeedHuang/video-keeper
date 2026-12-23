import { app, Menu, Tray, nativeImage } from 'electron'
import type { BrowserWindow } from 'electron'
import type { ShellState } from './window.ts'

export function createTray(win: BrowserWindow, state: ShellState): Tray | null {
  let tray: Tray | null = null
  try {
    tray = new Tray(nativeImage.createEmpty())
    state.hasTray = true
    tray.setToolTip('守藏 Keeper')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '显示', click: () => { win.show(); win.focus() } },
        { type: 'separator' },
        { label: '退出', click: () => { state.isQuitting = true; app.quit() } },
      ]),
    )
  } catch {
    state.hasTray = false
    tray = null
  }
  return tray
}
