import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'

import { IpcChannel } from '../shared/api'
import type { Daemon } from './daemon'
import { isTrustedSender } from './security'

function trusted(event: IpcMainInvokeEvent): void {
  if (!isTrustedSender(event.sender, event.senderFrame?.url)) {
    throw new Error(`refused IPC from ${event.senderFrame?.url ?? 'an unknown frame'}`)
  }
}

export function registerIpc(daemon: Daemon): void {
  ipcMain.handle(IpcChannel.daemonStatus, (event) => {
    trusted(event)
    return daemon.status
  })
  ipcMain.handle(IpcChannel.daemonRetry, (event) => {
    trusted(event)
    daemon.retry()
  })
  daemon.onStatus((status) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(IpcChannel.daemonStatusChanged, status)
    }
  })
}
