import { app, Menu, Tray, nativeImage } from 'electron'
import type { BrowserWindow } from 'electron'
import type { ShellState } from './window.ts'

function makeTrayIcon() {
  const size = 16
  const buf = Buffer.alloc(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    buf[i * 4] = 0xff
    buf[i * 4 + 1] = 0x8c
    buf[i * 4 + 2] = 0x5b
    buf[i * 4 + 3] = 0xff
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}

export function createTray(win: BrowserWindow, state: ShellState): Tray | null {
  let tray: Tray | null = null
  try {
    tray = new Tray(makeTrayIcon())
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
