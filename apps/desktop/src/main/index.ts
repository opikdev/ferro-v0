import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { app, BrowserWindow } from 'electron'

import { Daemon } from './daemon'
import { registerIpc } from './ipc'
import { loadKeybindings, registerKeybindings } from './keybindings'
import { setAppMenu } from './menu'
import { askBeforeQuitting, quitWithoutAsking } from './quit'
import { harden, registerAppScheme, serveRenderer } from './security'
import { keepStorageOnExit } from './storage'
import { Updates } from './updates'
import { createMainWindow } from './window'

const HOME_DIR = '.ferro'
// Dev builds run their own daemon, so they never replace or disturb the installed app's.
const DEV_HOME_DIR = '.ferro-dev'
const DAEMON_BINARY = 'ferrod'
const APP_DATA_DIR = 'app'
// Packaged builds take their icon from the bundle; dev builds would show Electron's.
const DEV_ICON = 'build/icon.png'

function ferroHome(): string {
  return process.env.FERRO_HOME || join(homedir(), app.isPackaged ? HOME_DIR : DEV_HOME_DIR)
}

function daemonBinary(): string {
  return app.isPackaged
    ? join(process.resourcesPath, DAEMON_BINARY)
    : resolve(app.getAppPath(), '../../target/debug', DAEMON_BINARY)
}

function showWindow(): void {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) {
    createMainWindow()
    return
  }
  if (window.isMinimized()) window.restore()
  window.focus()
}

// The single-instance lock lives in userData, so it must be set first or dev and installed builds
// would lock each other out. A custom FERRO_HOME keeps the app's own data there too.
if (process.env.FERRO_HOME) {
  app.setPath('userData', join(process.env.FERRO_HOME, APP_DATA_DIR))
} else if (!app.isPackaged) {
  app.setPath('userData', `${app.getPath('userData')} (dev)`)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.enableSandbox()
  registerAppScheme()

  const daemon = new Daemon({
    home: ferroHome(),
    binary: daemonBinary(),
    version: app.getVersion(),
    replaceRunning: !app.isPackaged,
  })

  app.on('second-instance', showWindow)
  app.on('activate', showWindow)
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  askBeforeQuitting(daemon)
  keepStorageOnExit()

  const start = async () => {
    await app.whenReady()
    if (!app.isPackaged) app.dock?.setIcon(join(app.getAppPath(), DEV_ICON))
    harden()
    loadKeybindings()
    setAppMenu()
    serveRenderer(join(import.meta.dirname, '../renderer'))
    const updates = new Updates(() => quitWithoutAsking(daemon))
    registerIpc(daemon, updates)
    registerKeybindings()
    daemon.start()
    createMainWindow()
    updates.start()
  }
  start().catch((error: unknown) => {
    console.error('Ferro failed to start:', error)
    app.exit(1)
  })
}
