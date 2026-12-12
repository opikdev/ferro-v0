import { BrowserWindow, type MenuItemConstructorOptions, webContents } from 'electron'

import { IpcChannel } from '../shared/api'

/** One ⌘+ or ⌘−, as much as Chromium's own zoom roles step. */
const STEP = 0.5

type Zoom = 'reset' | 'in' | 'out'

const ITEMS: Record<Zoom, { label: string; accelerator: string }> = {
  reset: { label: 'Actual Size', accelerator: 'CmdOrCtrl+0' },
  in: { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus' },
  out: { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-' },
}

/**
 * The View menu's zoom items. They zoom whatever has focus, as the built-in roles do, and a
 * Preview page tells its card, which shows the zoom: Chromium keeps it per site, so it outlasts
 * reloads and would otherwise go unnoticed.
 */
export function zoomItems(): MenuItemConstructorOptions[] {
  return [
    item('reset'),
    item('in'),
    // "Plus" needs Shift on most keyboards; ⌘= zooms in as well, as in browsers.
    { ...item('in'), accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true },
    item('out'),
  ]
}

/** The id of the Preview page the window's focus is in, if it is in one. */
const FOCUSED_PAGE = `(() => {
  const element = document.activeElement
  return element?.tagName === 'WEBVIEW' ? element.getWebContentsId() : null
})()`

function item(zoom: Zoom): MenuItemConstructorOptions {
  return { ...ITEMS[zoom], click: () => void zoomFocused(zoom) }
}

async function zoomFocused(zoom: Zoom): Promise<void> {
  const window = BrowserWindow.getFocusedWindow()
  if (!window) return
  const host = window.webContents
  // Electron's own idea of the focused contents keeps naming a page after focus left it.
  const focused: unknown = await host.executeJavaScript(FOCUSED_PAGE)
  const page = typeof focused === 'number' ? webContents.fromId(focused) : undefined
  const target = page && !page.isDestroyed() && page.hostWebContents === host ? page : host
  const level = target.getZoomLevel()
  target.setZoomLevel(zoom === 'reset' ? 0 : zoom === 'in' ? level + STEP : level - STEP)
  if (target !== host)
    host.send(IpcChannel.previewZoom, { guest: target.id, factor: target.getZoomFactor() })
}
