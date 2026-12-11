import { isAbsolute } from 'node:path'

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
import type { Daemon } from './daemon'
import { isSystemNote, notify, setBadge } from './notifications'
import { capturePage, clearSiteData, toggleDevtools } from './preview'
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

export function registerIpc(daemon: Daemon, updates: Updates): void {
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
        if (SAMPLES && isSampleTerminalCall(method, params))
          return { ok: true, result: await callSampleTerminal(method, params) }
        if (SAMPLES && isSampleConfigCall(method))
          return { ok: true, result: callSampleConfig(method, params) }
        if (SAMPLES && isSampleProjectCall(method, params))
          return { ok: true, result: callSampleProject(method, params) }
        if (SAMPLES && isSampleMethod(method))
          return { ok: true, result: callSample(method, params) }
        const result = await daemon.call(method, params)
        if (SAMPLES && ADDS_PROJECT.has(method)) adoptSampleProject(result)
        return { ok: true, result }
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
  ipcMain.handle(IpcChannel.notify, (event, note: unknown) => {
    trusted(event)
    if (!isSystemNote(note)) throw new Error('a notification needs a thread, a title and a body')
    notify(note, (thread) => broadcast(IpcChannel.notificationOpened, thread))
  })
  ipcMain.handle(IpcChannel.setBadge, (event, count: unknown) => {
    trusted(event)
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      throw new Error(`not a count: ${String(count)}`)
    }
    setBadge(count)
  })
  ipcMain.handle(IpcChannel.updateStatus, (event) => {
    trusted(event)
    return updates.status
  })
  ipcMain.handle(IpcChannel.updateCheck, (event) => {
    trusted(event)
    updates.check()
  })
  ipcMain.handle(IpcChannel.updateInstall, (event) => {
    trusted(event)
    updates.install()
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
  ipcMain.handle(IpcChannel.previewDevtools, (event, guest: unknown) => {
    trusted(event)
    toggleDevtools(event.sender, guestId(guest))
  })
  ipcMain.handle(IpcChannel.previewCapture, (event, guest: unknown) => {
    trusted(event)
    return capturePage(event.sender, guestId(guest))
  })
  ipcMain.handle(IpcChannel.previewClearData, (event, partition: unknown) => {
    trusted(event)
    if (typeof partition !== 'string') throw new Error('a partition is text')
    return clearSiteData(partition)
  })
  updates.onStatus((status) => broadcast(IpcChannel.updateStatusChanged, status))
  daemon.onStatus((status) => broadcast(IpcChannel.daemonStatusChanged, status))
  if (SAMPLES) {
    startSamples((notice) => broadcast(IpcChannel.notice, notice))
    startSampleTerminals((notice) => broadcast(IpcChannel.notice, notice))
    startSampleProjects((notice) => broadcast(IpcChannel.notice, notice))
  }
  daemon.onNotice((notice) => {
    // Real threads mustn't slip in among the samples.
    if (SAMPLES && /^(thread|task|goal)\./.test(notice.method)) return
    broadcast(IpcChannel.notice, notice)
  })
}
