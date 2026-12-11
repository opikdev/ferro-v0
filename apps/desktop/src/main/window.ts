import { join } from 'node:path'

import { app, BrowserWindow, dialog } from 'electron'

import { IpcChannel } from '../shared/api'
import { rendererUrl } from './security'
import { showTextMenus } from './text-menu'
import { rememberWindowState, savedWindowState } from './window-state'

const CHROME_COLOR = '#0c0c0b'
const DEFAULT_WIDTH = 1280
const DEFAULT_HEIGHT = 820
/** A second crash this soon after a reload stops the reloading, so a crash loop can't spin. */
const CRASH_LOOP_MS = 10_000
const RELOAD = 0

export function createMainWindow(): BrowserWindow {
  const saved = savedWindowState()
  const window = new BrowserWindow({
    ...(saved?.bounds ?? { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT }),
    minWidth: 760,
    minHeight: 480,
    show: false,
    titleBarStyle: 'hiddenInset',
    // Centres the traffic lights on the 40px header row, inside the 6px window inset.
    trafficLightPosition: { x: 18, y: 19 },
    backgroundColor: CHROME_COLOR,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      // Preview shows the dev server in a <webview>; `allowWebview` decides what it may be.
      webviewTag: true,
    },
  })
  if (saved?.maximized) window.maximize()
  if (saved?.fullScreen) window.setFullScreen(true)
  window.once('ready-to-show', () => window.show())
  rememberWindowState(window)
  showTextMenus(window.webContents)
  reportFullScreen(window)
  recoverFromCrashes(window)
  window.loadURL(rendererUrl()).catch((error: unknown) => {
    console.error('could not load the window:', error)
  })
  return window
}

function reportFullScreen(window: BrowserWindow): void {
  const send = (fullScreen: boolean) =>
    window.webContents.send(IpcChannel.fullScreenChanged, fullScreen)
  window.on('enter-full-screen', () => send(true))
  window.on('leave-full-screen', () => send(false))
}

/** Reloads a window whose page crashed; asks instead when it keeps crashing. */
function recoverFromCrashes(window: BrowserWindow): void {
  let lastCrash = 0
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return
    console.error(`the window's page stopped (${details.reason}, exit code ${details.exitCode})`)
    const now = Date.now()
    const looping = now - lastCrash < CRASH_LOOP_MS
    lastCrash = now
    if (!looping) {
      window.reload()
      return
    }
    dialog
      .showMessageBox(window, {
        type: 'warning',
        message: 'Ferro’s window keeps stopping',
        detail: 'Your threads keep running. Reload to try again, or quit and reopen Ferro.',
        buttons: ['Reload', 'Quit Ferro'],
        defaultId: RELOAD,
      })
      .then(({ response }) => (response === RELOAD ? window.reload() : app.quit()))
      .catch((error: unknown) => console.error('could not ask about the stopped window:', error))
  })
}
