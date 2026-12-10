import { BrowserWindow, clipboard, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'

import { IpcChannel, type Outcome, WINDOW_METHODS, type WindowMethod } from '../shared/api'
import type { Daemon } from './daemon'
import { isSystemNote, notify, setBadge } from './notifications'
import { isTrustedSender } from './security'
import type { Updates } from './updates'

function trusted(event: IpcMainInvokeEvent): void {
  if (!isTrustedSender(event.sender, event.senderFrame?.url)) {
    throw new Error(`refused IPC from ${event.senderFrame?.url ?? 'an unknown frame'}`)
  }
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
        return { ok: true, result: await daemon.call(method, params) }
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
  updates.onStatus((status) => broadcast(IpcChannel.updateStatusChanged, status))
  daemon.onStatus((status) => broadcast(IpcChannel.daemonStatusChanged, status))
  daemon.onNotice((notice) => broadcast(IpcChannel.notice, notice))
}
