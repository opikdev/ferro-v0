import {
  type ContextMenuParams,
  Menu,
  type MenuItemConstructorOptions,
  session,
  type WebContents,
  webContents,
  type WebPreferences,
} from 'electron'

import { IpcChannel } from '../shared/api'
import { shortcutFor } from '../shared/chords'
import { isLocalAddress, PREVIEW_PARTITION } from '../shared/preview'
import { openExternally } from './external'

const MAC = process.platform === 'darwin'

/** Partitions set up so far; each project's preview keeps its own cookies and storage. */
const prepared = new Set<string>()

/**
 * Lets the window's Preview `<webview>` attach, on the app's terms whatever the element asked
 * for: its own partition, no preload, no Node, sandboxed. Anything else is refused.
 */
export function allowWebview(preferences: WebPreferences, params: Record<string, string>): boolean {
  const { partition } = params
  if (partition === undefined || !PREVIEW_PARTITION.test(partition)) return false
  delete preferences.preload
  preferences.sandbox = true
  preferences.nodeIntegration = false
  preferences.nodeIntegrationInSubFrames = false
  preferences.contextIsolation = true
  preferences.webSecurity = true
  preferences.disableHtmlFullscreenWindowResize = true
  prepare(partition)
  return true
}

/** Keeps a Preview page to local addresses and gives the window back its keys. */
export function guardPreview(guest: WebContents, host: WebContents): void {
  const blocked = (url: string) => host.send(IpcChannel.previewBlocked, { guest: guest.id, url })

  // A link to another site stays put: the card offers it to the browser instead.
  guest.on('will-navigate', (event, url) => {
    if (isLocalAddress(url)) return
    event.preventDefault()
    blocked(url)
  })
  guest.on('will-redirect', (event, url) => {
    if (event.isMainFrame && !isLocalAddress(url)) {
      event.preventDefault()
      blocked(url)
    }
  })
  guest.setWindowOpenHandler(({ url }) => {
    if (isLocalAddress(url)) void guest.loadURL(url)
    else openExternally(url)
    return { action: 'deny' }
  })
  // The page has the keys while it's focused; the app's ⌘ shortcuts still belong to the window.
  guest.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return
    const command = shortcutFor(
      {
        key: input.key,
        code: input.code,
        metaKey: input.meta,
        ctrlKey: input.control,
        shiftKey: input.shift,
        altKey: input.alt,
      },
      MAC,
    )
    if (!command) return
    event.preventDefault()
    host.send(IpcChannel.commandRun, command)
  })
  guest.on('context-menu', (_event, params) => {
    Menu.buildFromTemplate(pageMenu(guest, params)).popup()
  })
}

/**
 * Docks the page's developer tools into `panel`, a blank page of the same window under it; with
 * none, closes them. A panel is used once: each opening brings a new one.
 */
export function dockDevtools(sender: WebContents, guest: number, panel: number | null): void {
  const page = ownGuest(sender, guest)
  if (page.isDevToolsOpened()) page.closeDevTools()
  if (panel === null) return
  page.setDevToolsWebContents(ownGuest(sender, panel))
  page.openDevTools()
}

/** The page as a PNG, base64-encoded. */
export async function capturePage(sender: WebContents, guest: number): Promise<string> {
  const image = await ownGuest(sender, guest).capturePage()
  return image.toPNG().toString('base64')
}

/** Forgets a project's preview cookies, storage and cache. */
export async function clearSiteData(partition: string): Promise<void> {
  if (!PREVIEW_PARTITION.test(partition)) throw new Error(`not a preview partition: ${partition}`)
  const site = session.fromPartition(partition)
  await Promise.all([site.clearStorageData(), site.clearCache()])
}

/** The window's own Preview page with id `guest`; another window's or a stray id is refused. */
function ownGuest(sender: WebContents, guest: number): WebContents {
  const page = webContents.fromId(guest)
  if (!page || page.isDestroyed() || page.hostWebContents !== sender)
    throw new Error(`no preview page ${guest} in this window`)
  return page
}

function prepare(partition: string): void {
  if (prepared.has(partition)) return
  prepared.add(partition)
  const site = session.fromPartition(partition)
  // A dev app has no need for the camera, location or notifications, and Ferro won't grant them.
  site.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  site.setPermissionCheckHandler(() => false)
  // Navigations the page didn't start, such as typed addresses, are checked here too. The page's
  // developer tools load in its session as well, from Electron's own `devtools:` pages.
  site.webRequest.onBeforeRequest((details, callback) =>
    callback({
      cancel:
        details.resourceType === 'mainFrame' &&
        !isLocalAddress(details.url) &&
        !details.url.startsWith('devtools://'),
    }),
  )
  // A file the page offers goes to the browser, which knows where downloads belong; Preview
  // would otherwise ask where to save it.
  site.on('will-download', (event, item) => {
    event.preventDefault()
    openExternally(item.getURL())
  })
}

function pageMenu(guest: WebContents, params: ContextMenuParams): MenuItemConstructorOptions[] {
  const history = guest.navigationHistory
  const items: MenuItemConstructorOptions[] = []
  if (history.canGoBack()) items.push({ label: 'Back', click: () => history.goBack() })
  if (history.canGoForward()) items.push({ label: 'Forward', click: () => history.goForward() })
  items.push({ label: 'Reload', click: () => guest.reload() }, { type: 'separator' })
  if (params.linkURL !== '')
    items.push({ label: 'Open link in your browser', click: () => openExternally(params.linkURL) })
  // Plain items rather than roles: macOS gives roles icons, which leave the other items indented.
  if (params.selectionText.trim() !== '')
    items.push({ label: 'Copy', accelerator: 'CmdOrCtrl+C', click: () => guest.copy() })
  if (params.isEditable)
    items.push(
      { label: 'Cut', accelerator: 'CmdOrCtrl+X', click: () => guest.cut() },
      { label: 'Paste', accelerator: 'CmdOrCtrl+V', click: () => guest.paste() },
    )
  items.push(
    { type: 'separator' },
    { label: 'Inspect element', click: () => guest.inspectElement(params.x, params.y) },
  )
  return items.filter(
    (item, index, all) => item.type !== 'separator' || all[index - 1]?.type !== 'separator',
  )
}
