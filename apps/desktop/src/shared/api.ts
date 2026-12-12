import type { Method, Notice, ParamsOf, ResultOf } from '@ferro/protocol'

import type { CommandId } from './commands'
import type { KeyOverrides } from './keymap'
import type { NotePrefs, Tone } from './notes'

export type DaemonStatus =
  | { state: 'starting' }
  | { state: 'connected'; version: string; pid: number }
  | { state: 'unavailable'; reason: string }

export const IpcChannel = {
  daemonStatus: 'daemon:status',
  daemonStatusChanged: 'daemon:status-changed',
  daemonRetry: 'daemon:retry',
  request: 'ferro:request',
  notice: 'ferro:notice',
  chooseFolder: 'dialog:choose-folder',
  notificationOpened: 'notification:opened',
  takeOpenedThread: 'notification:take-opened',
  notePrefs: 'notification:prefs',
  setNotePrefs: 'notification:set-prefs',
  notePrefsChanged: 'notification:prefs-changed',
  playTone: 'notification:play-tone',
  updateStatus: 'update:status',
  updateStatusChanged: 'update:status-changed',
  updateCheck: 'update:check',
  updateInstall: 'update:install',
  whatsNew: 'update:whatsNew',
  whatsNewSeen: 'update:whatsNewSeen',
  commandRun: 'command:run',
  keybindings: 'keybindings:get',
  setKeybindings: 'keybindings:set',
  keybindingsChanged: 'keybindings:changed',
  fullScreenChanged: 'window:full-screen-changed',
  fullScreen: 'window:full-screen',
  copyText: 'clipboard:copy-text',
  revealPath: 'shell:reveal-path',
  editors: 'shell:editors',
  openInEditor: 'shell:open-in-editor',
  openPath: 'shell:open-path',
  previewBlocked: 'preview:blocked',
  previewZoom: 'preview:zoom',
  previewDevtools: 'preview:devtools',
  previewCapture: 'preview:capture',
  previewClearData: 'preview:clear-data',
  watchFolder: 'folder:watch',
  unwatchFolder: 'folder:unwatch',
  folderChanged: 'folder:changed',
} as const

/** Code editors Ferro can open a worktree in, by the URL scheme each registers. */
export const EDITORS = {
  cursor: { name: 'Cursor', scheme: 'cursor' },
  vscode: { name: 'VS Code', scheme: 'vscode' },
  zed: { name: 'Zed', scheme: 'zed' },
} as const

export type EditorId = keyof typeof EDITORS

export function isEditorId(value: unknown): value is EditorId {
  return typeof value === 'string' && Object.hasOwn(EDITORS, value)
}

/** Where a new version is; `off` in builds with no feed to update from, such as dev builds. */
/** What a version that just installed brings, from its release notes. */
export interface WhatsNew {
  version: string
  /** Plain text; empty when the release had none. */
  notes: string
}

export type UpdateStatus =
  | { state: 'off' }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'downloading'; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'failed'; message: string }

/** The ferrod methods the window may call; the rest, such as `daemon.shutdown`, stay with main. */
export const WINDOW_METHODS = [
  'project.add',
  'project.list',
  'project.update',
  'project.remove',
  'project.locate',
  'project.init',
  'project.create',
  'project.clone',
  'project.cancelClone',
  'project.committer',
  'project.setCommitter',
  'setup.check',
  'setup.run',
  'agent.list',
  'agent.refresh',
  'namedAgent.list',
  'namedAgent.save',
  'namedAgent.delete',
  'thread.list',
  'thread.create',
  'thread.events',
  'thread.rename',
  'thread.setModel',
  'thread.pin',
  'thread.archive',
  'thread.unarchive',
  'thread.skipSetup',
  'thread.archived',
  'thread.delete',
  'turn.send',
  'queue.edit',
  'queue.remove',
  'queue.sendNow',
  'queue.resume',
  'turn.rewind',
  'turn.interrupt',
  'request.answer',
  'changes.get',
  'changes.commits',
  'changes.sides',
  'changes.revert',
  'changes.undo',
  'files.list',
  'files.read',
  'terminal.open',
  'terminal.list',
  'terminal.scrollback',
  'terminal.write',
  'terminal.resize',
  'terminal.close',
  'terminal.restart',
  'terminal.stop',
  'line.ship',
  'line.merge',
  'line.setMergeWhenGreen',
  'task.list',
  'task.create',
  'task.edit',
  'task.setStatus',
  'task.move',
  'task.approve',
  'task.start',
  'task.discard',
  'goal.approveAll',
  'goal.interrupt',
  'issue.list',
  'project.setup',
  'project.branches',
  'project.files',
  'project.commands',
  'attachment.add',
  'speech.model',
  'speech.download',
  'speech.remove',
  'dictation.start',
  'dictation.feed',
  'dictation.finish',
  'dictation.cancel',
  'project.setTrust',
  'settings.get',
  'settings.set',
  'spend.today',
  'spend.history',
  'project.config',
  'project.setConfig',
  'project.review',
] as const satisfies readonly Method[]

export type WindowMethod = (typeof WINDOW_METHODS)[number]

/** How main answers a forwarded request: an error crosses IPC as plain text. */
export type Outcome = { ok: true; result: unknown } | { ok: false; message: string }

/** What the preload script exposes to the window as `window.ferro`. */
export interface FerroApi {
  daemon: {
    status(): Promise<DaemonStatus>
    retry(): Promise<void>
    onStatus(listener: (status: DaemonStatus) => void): () => void
  }
  request<M extends WindowMethod>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>>
  onNotice(listener: (notice: Notice) => void): () => void
  /** Asks for a folder; `null` when the user cancels. */
  chooseFolder(): Promise<string | null>
  /** Where a file or folder dropped on the window is on disk; empty for one that isn't a file. */
  pathOf(file: File): string
  /** Called with a thread's id when the user clicks its system notification. */
  onNotificationOpened(listener: (thread: string) => void): () => void
  /** The thread a notification click opened while no window was, once. */
  takeOpenedThread(): Promise<string | null>
  notePrefs: {
    get(): Promise<NotePrefs>
    set(prefs: NotePrefs): Promise<void>
    onChange(listener: (prefs: NotePrefs) => void): () => void
    play(tone: Tone): Promise<void>
  }
  updates: {
    status(): Promise<UpdateStatus>
    onStatus(listener: (status: UpdateStatus) => void): () => void
    check(): Promise<void>
    /** Restarts into the downloaded version. */
    install(): Promise<void>
    /** What's new in this version, once, right after it installed. */
    whatsNew(): Promise<WhatsNew | null>
    whatsNewSeen(): Promise<void>
  }
  /** Called with a command chosen from the app menu. */
  onCommand(listener: (command: CommandId) => void): () => void
  /** The keys the user chose in place of commands' own, kept by main. */
  keybindings: {
    get(): Promise<unknown>
    set(overrides: KeyOverrides): Promise<void>
    onChange(listener: (overrides: unknown) => void): () => void
  }
  isFullScreen(): Promise<boolean>
  onFullScreen(listener: (fullScreen: boolean) => void): () => void
  copyText(text: string): Promise<void>
  /** Shows a file or folder in Finder. */
  revealPath(path: string): Promise<void>
  /** The editors installed on this Mac, in `EDITORS` order. */
  editors(): Promise<EditorId[]>
  /** Opens `path` in the editor, at `line` when given. */
  openInEditor(editor: EditorId, path: string, line?: number): Promise<void>
  /** Opens a file with the app macOS picks for it. */
  openPath(path: string): Promise<void>
  /** Calls `onChange` soon after anything under the folder changes, until the returned stop. */
  watchFolder(path: string, onChange: () => void): () => void
  preview: {
    /** Called when a Preview page tried to leave for an address that isn't local. */
    onBlocked(listener: (blocked: PreviewBlocked) => void): () => void
    /** Called when a Preview page was zoomed from the View menu or its keys. */
    onZoom(listener: (zoom: PreviewZoom) => void): () => void
    /** Docks the page's developer tools into `panel`, another preview page; null closes them. */
    devtools(guest: number, panel: number | null): Promise<void>
    /** The page as a base64 PNG. */
    capture(guest: number): Promise<string>
    clearSiteData(partition: string): Promise<void>
  }
}

export interface PreviewZoom {
  guest: number
  factor: number
}

export interface PreviewBlocked {
  guest: number
  url: string
}
