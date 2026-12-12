import { isAbsolute } from 'node:path'

import type { Method, Notice, ParamsOf, ResultOf, ThreadId } from '@ferro/protocol'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  shell,
} from 'electron'

import {
  EDITORS,
  type EditorId,
  IpcChannel,
  isEditorId,
  type Outcome,
  WINDOW_METHODS,
  type WindowMethod,
} from '../shared/api'
import { TONES } from '../shared/notes'
import type { Daemon } from './daemon'
import { Notifier, playTone } from './notifications'
import { capturePage, clearSiteData, dockDevtools } from './preview'
import { callSampleConfig, isSampleConfigCall } from './sample-config'
import {
  adoptSampleProject,
  callSampleProject,
  isSampleProjectCall,
  startSampleProjects,
} from './sample-projects'
import { callSampleTerminal, isSampleTerminalCall, startSampleTerminals } from './sample-terminals'
import { callSample, isSampleMethod, startSamples } from './samples'
import { isTrustedSender } from './security'
import type { Updates } from './updates'
import { unwatchFolder, watchFolder } from './watch'
import { clearWhatsNew, readWhatsNew } from './whats-new'
import { createMainWindow } from './window'

/** Dev only: the sidebar's sample threads stand in for ferrod's (see samples.ts). */
const SAMPLES = !app.isPackaged && process.env.FERRO_SAMPLES === '1'
/** Calls whose new project the sample list keeps, as ferrod added it. */
const ADDS_PROJECT = new Set(['project.add', 'project.create', 'project.clone'])

function trusted(event: IpcMainInvokeEvent): void {
  if (!isTrustedSender(event.sender, event.senderFrame?.url)) {
    throw new Error(`refused IPC from ${event.senderFrame?.url ?? 'an unknown frame'}`)
  }
}

function guestId(guest: unknown): number {
  if (typeof guest !== 'number' || !Number.isInteger(guest))
    throw new Error('a page id is a number')
  return guest
}

function absolutePath(path: unknown): string {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('expected an absolute path')
  return path
}

function isWindowMethod(method: unknown): method is WindowMethod {
  return WINDOW_METHODS.some((allowed) => allowed === method)
}

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(channel, payload)
  }
}

/** Answers a method as the window would be answered: samples in sample mode, else ferrod. */
async function call(daemon: Daemon, method: Method, params: unknown): Promise<unknown> {
  if (SAMPLES && isSampleTerminalCall(method, params)) return callSampleTerminal(method, params)
  if (SAMPLES && isSampleConfigCall(method)) return callSampleConfig(method, params)
  if (SAMPLES && isSampleProjectCall(method, params)) return callSampleProject(method, params)
  if (SAMPLES && isSampleMethod(method)) return callSample(method, params)
  const result = await daemon.call(method, params)
  if (SAMPLES && ADDS_PROJECT.has(method)) adoptSampleProject(result)
  return result
}

function request<M extends Method>(
  daemon: Daemon,
  method: M,
  params: ParamsOf<M>,
): Promise<ResultOf<M>> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generated Methods table is the contract for what ferrod and the samples return
  return call(daemon, method, params) as Promise<ResultOf<M>>
}

/** A thread a banner click opened before any window could; the next window takes it. */
let opened: ThreadId | null = null

/** Brings a window forward, making one if none is open, on `thread` when given. */
function openOn(thread: ThreadId | null): void {
  const [window] = BrowserWindow.getAllWindows()
  if (!window) {
    opened = thread
    createMainWindow()
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  if (thread !== null) window.webContents.send(IpcChannel.notificationOpened, thread)
}

export function registerIpc(daemon: Daemon, updates: Updates): void {
  const notifier = new Notifier({
    threads: () => request(daemon, 'thread.list', null),
    projects: () => request(daemon, 'project.list', null),
    open: openOn,
  })
  notifier.load()
  const catchUp = () =>
    notifier
      .catchUp()
      .catch((error: unknown) => console.error('notifications could not catch up:', error))
  const onNotice = (notice: Notice) => {
    broadcast(IpcChannel.notice, notice)
    notifier.notice(notice)
  }
  ipcMain.handle(IpcChannel.daemonStatus, (event) => {
    trusted(event)
    return daemon.status
  })
  ipcMain.handle(IpcChannel.daemonRetry, (event) => {
    trusted(event)
    daemon.retry()
  })
  ipcMain.handle(
    IpcChannel.request,
    async (event, method: unknown, params: unknown): Promise<Outcome> => {
      trusted(event)
      if (!isWindowMethod(method)) throw new Error(`the window may not call ${String(method)}`)
      try {
        return { ok: true, result: await call(daemon, method, params) }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) }
      }
    },
  )
  ipcMain.handle(IpcChannel.chooseFolder, async (event) => {
    trusted(event)
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = { properties: ['openDirectory' as const], buttonLabel: 'Add project' }
    const chosen = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
  })
  ipcMain.handle(IpcChannel.notePrefs, (event) => {
    trusted(event)
    return notifier.prefs
  })
  ipcMain.handle(IpcChannel.setNotePrefs, async (event, prefs: unknown) => {
    trusted(event)
    broadcast(IpcChannel.notePrefsChanged, await notifier.setPrefs(prefs))
  })
  ipcMain.handle(IpcChannel.playTone, (event, tone: unknown) => {
    trusted(event)
    const known = TONES.find((each) => each === tone)
    if (!known) throw new Error(`no such tone: ${String(tone)}`)
    playTone(known)
  })
  ipcMain.handle(IpcChannel.takeOpenedThread, (event) => {
    trusted(event)
    const thread = opened
    opened = null
    return thread
  })
  ipcMain.handle(IpcChannel.updateStatus, (event) => {
    trusted(event)
    return updates.status
  })
  ipcMain.handle(IpcChannel.updateCheck, (event) => {
    trusted(event)
    updates.check(true)
  })
  ipcMain.handle(IpcChannel.updateInstall, async (event) => {
    trusted(event)
    await updates.install()
  })
  ipcMain.handle(IpcChannel.whatsNew, (event) => {
    trusted(event)
    return readWhatsNew()
  })
  ipcMain.handle(IpcChannel.whatsNewSeen, async (event) => {
    trusted(event)
    await clearWhatsNew()
  })
  ipcMain.handle(IpcChannel.fullScreen, (event) => {
    trusted(event)
    return BrowserWindow.fromWebContents(event.sender)?.isFullScreen() ?? false
  })
  ipcMain.handle(IpcChannel.copyText, async (event, text: unknown) => {
    trusted(event)
    if (typeof text !== 'string') throw new Error('only text can be copied')
    await clipboard.writeText(text)
  })
  ipcMain.handle(IpcChannel.revealPath, (event, path: unknown) => {
    trusted(event)
    shell.showItemInFolder(absolutePath(path))
  })
  ipcMain.handle(IpcChannel.editors, (event): EditorId[] => {
    trusted(event)
    return Object.entries(EDITORS)
      .filter(([, { scheme }]) => app.getApplicationNameForProtocol(`${scheme}://`) !== '')
      .map(([id]) => id)
      .filter(isEditorId)
  })
  ipcMain.handle(
    IpcChannel.openInEditor,
    async (event, editor: unknown, path: unknown, line: unknown) => {
      trusted(event)
      if (!isEditorId(editor)) throw new Error(`unknown editor ${String(editor)}`)
      // Each editor's `file` URL takes `:line` after the path, as VS Code's does.
      const at = typeof line === 'number' && Number.isInteger(line) && line > 0 ? `:${line}` : ''
      await shell.openExternal(
        `${EDITORS[editor].scheme}://file${encodeURI(absolutePath(path))}${at}`,
      )
    },
  )
  ipcMain.handle(IpcChannel.openPath, async (event, path: unknown) => {
    trusted(event)
    const failure = await shell.openPath(absolutePath(path))
    if (failure !== '') throw new Error(failure)
  })
  ipcMain.handle(IpcChannel.previewDevtools, (event, guest: unknown, panel: unknown) => {
    trusted(event)
    dockDevtools(event.sender, guestId(guest), panel === null ? null : guestId(panel))
  })
  ipcMain.handle(IpcChannel.previewCapture, (event, guest: unknown) => {
    trusted(event)
    return capturePage(event.sender, guestId(guest))
  })
  ipcMain.handle(IpcChannel.watchFolder, (event, path: unknown) => {
    trusted(event)
    watchFolder(event.sender, absolutePath(path))
  })
  ipcMain.handle(IpcChannel.unwatchFolder, (event, path: unknown) => {
    trusted(event)
    unwatchFolder(event.sender, absolutePath(path))
  })
  ipcMain.handle(IpcChannel.previewClearData, (event, partition: unknown) => {
    trusted(event)
    if (typeof partition !== 'string') throw new Error('a partition is text')
    return clearSiteData(partition)
  })
  updates.onStatus((status) => broadcast(IpcChannel.updateStatusChanged, status))
  daemon.onStatus((status) => {
    broadcast(IpcChannel.daemonStatusChanged, status)
    if (status.state === 'connected') void catchUp()
  })
  if (SAMPLES) {
    startSamples(onNotice)
    startSampleTerminals(onNotice)
    startSampleProjects(onNotice)
  }
  daemon.onNotice((notice) => {
    // Real threads mustn't slip in among the samples.
    if (SAMPLES && /^(thread|task|goal)\./.test(notice.method)) return
    onNotice(notice)
  })
}
