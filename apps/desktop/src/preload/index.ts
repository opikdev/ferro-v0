import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import { type DaemonStatus, type FerroApi, IpcChannel } from '../shared/api'

const api: FerroApi = {
  daemon: {
    status: () => ipcRenderer.invoke(IpcChannel.daemonStatus),
    retry: () => ipcRenderer.invoke(IpcChannel.daemonRetry),
    onStatus(listener) {
      const forward = (_event: IpcRendererEvent, status: DaemonStatus) => listener(status)
      ipcRenderer.on(IpcChannel.daemonStatusChanged, forward)
      return () => ipcRenderer.off(IpcChannel.daemonStatusChanged, forward)
    },
  },
}

contextBridge.exposeInMainWorld('ferro', api)
