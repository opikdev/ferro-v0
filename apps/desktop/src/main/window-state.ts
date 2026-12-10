import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, type BrowserWindow, type Rectangle, screen } from 'electron'

const STATE_FILE = 'window-state.json'
const SAVE_DELAY_MS = 500
/** How much of a saved window must still be on a display for it to come back there. */
const MIN_VISIBLE_PX = 100

export interface WindowState {
  bounds: Rectangle
  maximized: boolean
  fullScreen: boolean
}

function isRectangle(value: unknown): value is Rectangle {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(Reflect.get(value, key)))
  )
}

function isWindowState(value: unknown): value is WindowState {
  return (
    typeof value === 'object' &&
    value !== null &&
    isRectangle(Reflect.get(value, 'bounds')) &&
    typeof Reflect.get(value, 'maximized') === 'boolean' &&
    typeof Reflect.get(value, 'fullScreen') === 'boolean'
  )
}

/** Whether `bounds` shows at least a corner big enough to grab on one of `displays`. */
export function isReachable(bounds: Rectangle, displays: readonly Rectangle[]): boolean {
  return displays.some((display) => {
    const width =
      Math.min(bounds.x + bounds.width, display.x + display.width) - Math.max(bounds.x, display.x)
    const height =
      Math.min(bounds.y + bounds.height, display.y + display.height) - Math.max(bounds.y, display.y)
    return width >= MIN_VISIBLE_PX && height >= MIN_VISIBLE_PX
  })
}

function statePath(): string {
  return join(app.getPath('userData'), STATE_FILE)
}

/** The last window's place, if it can still be seen; `undefined` opens a fresh one. */
export function savedWindowState(): WindowState | undefined {
  let saved: unknown
  try {
    saved = JSON.parse(readFileSync(statePath(), 'utf8'))
  } catch {
    // No saved state yet, or a damaged file: open where a new window opens.
    return undefined
  }
  if (!isWindowState(saved)) return undefined
  const displays = screen.getAllDisplays().map((display) => display.workArea)
  return isReachable(saved.bounds, displays) ? saved : undefined
}

/** Saves where `window` is whenever it moves, so the next launch opens it there. */
export function rememberWindowState(window: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const save = () => {
    clearTimeout(timer)
    if (window.isDestroyed()) return
    const state: WindowState = {
      bounds: window.getNormalBounds(),
      maximized: window.isMaximized(),
      fullScreen: window.isFullScreen(),
    }
    try {
      writeFileSync(statePath(), JSON.stringify(state))
    } catch (error) {
      console.error('could not save the window state:', error)
    }
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY_MS)
  }
  window.on('resize', later)
  window.on('move', later)
  window.on('maximize', later)
  window.on('unmaximize', later)
  window.on('enter-full-screen', save)
  window.on('leave-full-screen', save)
  window.on('close', save)
}
