import type { Notice, ResultOf } from '@ferro/protocol'
import { contextBridge, ipcRenderer, type IpcRendererEvent, webUtils } from 'electron'

import {
  type DaemonStatus,
  type FerroApi,
  IpcChannel,
  type Outcome,
  type PreviewBlocked,
  type PreviewZoom,
  type UpdateStatus,
} from '../shared/api'
import { type CommandId, isCommandId } from '../shared/commands'
import type { NotePrefs } from '../shared/notes'

/** Who listens to each watched folder; main watches a folder once for all of them. */
const folderListeners = new Map<string, Set<() => void>>()
ipcRenderer.on(IpcChannel.folderChanged, (_event, path: string) => {
  for (const listener of folderListeners.get(path) ?? []) listener()
})

function watchFolder(path: string, onChange: () => void): () => void {
  let listeners = folderListeners.get(path)
  if (!listeners) {
    listeners = new Set()
    folderListeners.set(path, listeners)
    void ipcRenderer.invoke(IpcChannel.watchFolder, path)
  }
  // Each call gets its own entry, even with the same function.
  const listener = () => onChange()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    folderListeners.delete(path)
    void ipcRenderer.invoke(IpcChannel.unwatchFolder, path)
  }
}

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
  async request(method, params) {
    const outcome: Outcome = await ipcRenderer.invoke(IpcChannel.request, method, params)
    if (!outcome.ok) throw new Error(outcome.message)
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generated Methods table is the contract for what ferrod returns
    return outcome.result as ResultOf<typeof method>
  },
  onNotice(listener) {
    const forward = (_event: IpcRendererEvent, notice: Notice) => listener(notice)
    ipcRenderer.on(IpcChannel.notice, forward)
    return () => ipcRenderer.off(IpcChannel.notice, forward)
  },
  chooseFolder: () => ipcRenderer.invoke(IpcChannel.chooseFolder),
  pathOf: (file) => webUtils.getPathForFile(file),
  onNotificationOpened(listener) {
    const forward = (_event: IpcRendererEvent, thread: string) => listener(thread)
    ipcRenderer.on(IpcChannel.notificationOpened, forward)
    return () => ipcRenderer.off(IpcChannel.notificationOpened, forward)
  },
  takeOpenedThread: () => ipcRenderer.invoke(IpcChannel.takeOpenedThread),
  notePrefs: {
    get: () => ipcRenderer.invoke(IpcChannel.notePrefs),
    set: (prefs) => ipcRenderer.invoke(IpcChannel.setNotePrefs, prefs),
    onChange(listener) {
      const forward = (_event: IpcRendererEvent, prefs: NotePrefs) => listener(prefs)
      ipcRenderer.on(IpcChannel.notePrefsChanged, forward)
      return () => ipcRenderer.off(IpcChannel.notePrefsChanged, forward)
    },
    play: (tone) => ipcRenderer.invoke(IpcChannel.playTone, tone),
  },
  updates: {
    status: () => ipcRenderer.invoke(IpcChannel.updateStatus),
    onStatus(listener) {
      const forward = (_event: IpcRendererEvent, status: UpdateStatus) => listener(status)
      ipcRenderer.on(IpcChannel.updateStatusChanged, forward)
      return () => ipcRenderer.off(IpcChannel.updateStatusChanged, forward)
    },
    check: () => ipcRenderer.invoke(IpcChannel.updateCheck),
    install: () => ipcRenderer.invoke(IpcChannel.updateInstall),
    whatsNew: () => ipcRenderer.invoke(IpcChannel.whatsNew),
    whatsNewSeen: () => ipcRenderer.invoke(IpcChannel.whatsNewSeen),
  },
  onCommand(listener) {
    const forward = (_event: IpcRendererEvent, command: unknown) => {
      if (isCommandId(command)) listener(command satisfies CommandId)
    }
    ipcRenderer.on(IpcChannel.commandRun, forward)
    return () => ipcRenderer.off(IpcChannel.commandRun, forward)
  },
  keybindings: {
    get: () => ipcRenderer.invoke(IpcChannel.keybindings),
    set: (overrides) => ipcRenderer.invoke(IpcChannel.setKeybindings, overrides),
    onChange(listener) {
      const forward = (_event: IpcRendererEvent, overrides: unknown) => listener(overrides)
      ipcRenderer.on(IpcChannel.keybindingsChanged, forward)
      return () => ipcRenderer.off(IpcChannel.keybindingsChanged, forward)
    },
  },
  isFullScreen: () => ipcRenderer.invoke(IpcChannel.fullScreen),
  onFullScreen(listener) {
    const forward = (_event: IpcRendererEvent, fullScreen: boolean) => listener(fullScreen)
    ipcRenderer.on(IpcChannel.fullScreenChanged, forward)
    return () => ipcRenderer.off(IpcChannel.fullScreenChanged, forward)
  },
  copyText: (text) => ipcRenderer.invoke(IpcChannel.copyText, text),
  revealPath: (path) => ipcRenderer.invoke(IpcChannel.revealPath, path),
  editors: () => ipcRenderer.invoke(IpcChannel.editors),
  openInEditor: (editor, path, line) =>
    ipcRenderer.invoke(IpcChannel.openInEditor, editor, path, line),
  openPath: (path) => ipcRenderer.invoke(IpcChannel.openPath, path),
  watchFolder,
  preview: {
    onBlocked(listener) {
      const forward = (_event: IpcRendererEvent, blocked: PreviewBlocked) => listener(blocked)
      ipcRenderer.on(IpcChannel.previewBlocked, forward)
      return () => ipcRenderer.off(IpcChannel.previewBlocked, forward)
    },
    onZoom(listener) {
      const forward = (_event: IpcRendererEvent, zoom: PreviewZoom) => listener(zoom)
      ipcRenderer.on(IpcChannel.previewZoom, forward)
      return () => ipcRenderer.off(IpcChannel.previewZoom, forward)
    },
    devtools: (guest, panel) => ipcRenderer.invoke(IpcChannel.previewDevtools, guest, panel),
    capture: (guest) => ipcRenderer.invoke(IpcChannel.previewCapture, guest),
    clearSiteData: (partition) => ipcRenderer.invoke(IpcChannel.previewClearData, partition),
  },
}

contextBridge.exposeInMainWorld('ferro', api)
