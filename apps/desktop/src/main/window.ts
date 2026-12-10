import { join } from 'node:path'

import { BrowserWindow } from 'electron'

import { rendererUrl } from './security'

const CHROME_COLOR = '#0c0c0b'

export function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 480,
    show: false,
    titleBarStyle: 'hiddenInset',
    // Centres the traffic lights in the sidebar's 44px top bar, inside the 6px window inset.
    trafficLightPosition: { x: 18, y: 20 },
    backgroundColor: CHROME_COLOR,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })
  window.once('ready-to-show', () => window.show())
  window.loadURL(rendererUrl()).catch((error: unknown) => {
    console.error('could not load the window:', error)
  })
  return window
}
