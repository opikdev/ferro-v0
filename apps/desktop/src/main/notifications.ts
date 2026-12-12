import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Notice, Project, ProjectId, Thread, ThreadId } from '@ferro/protocol'
import { app, BrowserWindow, Notification } from 'electron'

import {
  budgetNote,
  DEFAULT_PREFS,
  isMuted,
  type NoteKind,
  type NotePrefs,
  noteFor,
  readPrefs,
  type Tone,
} from '../shared/notes'

const MAX_TEXT = 300
/** The user's choices, beside the window state in userData. */
const FILE = 'notifications.json'
const SYSTEM_SOUNDS = '/System/Library/Sounds'

/** What the notifier reads from ferrod, and how it brings a thread up. */
interface Sources {
  threads: () => Promise<Thread[]>
  projects: () => Promise<Project[]>
  /** Brings a window forward, on the thread when there is one. */
  open: (thread: ThreadId | null) => void
}

interface Banner {
  /** One banner per key, so a newer one about the same thing replaces the last. */
  key: string
  kind: NoteKind
  title: string
  subtitle: string
  body: string
  /** The thread a click opens, if any. */
  thread: ThreadId | null
}

/**
 * Decides banners and the Dock badge from what ferrod says, so both work while no window is
 * open. A window with focus shows its own toasts instead, since it knows what's in view.
 */
export class Notifier {
  readonly #sources: Sources
  readonly #threads = new Map<ThreadId, Thread>()
  readonly #projects = new Map<ProjectId, string>()
  // Kept so click handlers outlive garbage collection.
  readonly #shown = new Map<string, Notification>()
  #prefs: NotePrefs = DEFAULT_PREFS
  #badge = -1

  constructor(sources: Sources) {
    this.#sources = sources
  }

  get prefs(): NotePrefs {
    return this.#prefs
  }

  /** Reads the user's choices; call before the first notice. */
  load(): void {
    try {
      this.#prefs = readPrefs(JSON.parse(readFileSync(filePath(), 'utf8')))
    } catch {
      // Nothing chosen yet, or a damaged file: the defaults stand.
      this.#prefs = DEFAULT_PREFS
    }
  }

  async setPrefs(asked: unknown): Promise<NotePrefs> {
    this.#prefs = readPrefs(asked)
    await writeFile(filePath(), `${JSON.stringify(this.#prefs, null, 2)}\n`)
    return this.#prefs
  }

  /** Learns the threads and projects there are now, so the next change can be told apart. */
  async catchUp(): Promise<void> {
    const [threads, projects] = await Promise.all([
      this.#sources.threads(),
      this.#sources.projects(),
    ])
    this.#threads.clear()
    for (const thread of threads) this.#threads.set(thread.id, thread)
    for (const project of projects) this.#projects.set(project.id, project.name)
    this.#updateBadge()
  }

  notice(notice: Notice): void {
    switch (notice.method) {
      case 'thread.updated': {
        const thread = notice.params
        const before = this.#threads.get(thread.id)?.state
        this.#threads.set(thread.id, thread)
        const note = noteFor(before, thread)
        if (note)
          this.#banner({
            key: `thread:${thread.id}`,
            kind: note.kind,
            title: thread.title,
            subtitle: this.#projects.get(thread.project) ?? '',
            body: note.text,
            thread: thread.id,
          })
        this.#updateBadge()
        break
      }
      case 'thread.removed':
        this.#threads.delete(notice.params.thread)
        this.#updateBadge()
        break
      case 'project.updated':
        this.#projects.set(notice.params.id, notice.params.name)
        break
      case 'project.removed':
        this.#projects.delete(notice.params.project)
        break
      case 'budget.warned': {
        const { thread } = notice.params
        const note = budgetNote(
          notice.params,
          thread === null ? undefined : this.#threads.get(thread)?.title,
        )
        this.#banner({
          key: `budget:${thread ?? 'today'}`,
          kind: 'budget',
          title: note.title,
          subtitle: '',
          body: note.text,
          thread,
        })
        break
      }
      case 'thread.event':
      case 'thread.delta':
      case 'terminal.output':
      case 'terminal.updated':
      case 'task.updated':
      case 'task.removed':
      case 'project.cloneProgress':
      case 'settings.updated':
      case 'spend.updated':
      case 'speech.updated':
      case 'setup.output':
        break
    }
  }

  #banner(banner: Banner): void {
    const delivery = this.#prefs.delivery[banner.kind]
    if (delivery === 'off' || delivery === 'inApp' || isMuted(this.#prefs)) return
    // A window in front shows a toast instead, unless the user already looks at the thread.
    if (BrowserWindow.getFocusedWindow() !== null || !Notification.isSupported()) return
    const sound = delivery === 'bannerAndSound'
    this.#shown.get(banner.key)?.close()
    const notification = new Notification({
      title: banner.title.slice(0, MAX_TEXT),
      subtitle: banner.subtitle,
      body: banner.body.slice(0, MAX_TEXT),
      silent: !sound,
      // macOS plays it with the banner, so Focus and Do Not Disturb silence it too.
      ...(sound && process.platform === 'darwin' ? { sound: this.#prefs.tone } : {}),
    })
    notification.on('click', () => {
      this.#shown.delete(banner.key)
      this.#sources.open(banner.thread)
    })
    notification.on('close', () => {
      if (this.#shown.get(banner.key) === notification) this.#shown.delete(banner.key)
    })
    this.#shown.set(banner.key, notification)
    notification.show()
    if (banner.kind === 'asks') app.dock?.bounce('informational')
  }

  /** The Dock counts what the sidebar's Needs you group lists: threads waiting or failed. */
  #updateBadge(): void {
    let count = 0
    for (const thread of this.#threads.values())
      if (thread.archivedAt === null && (thread.state === 'needsYou' || thread.state === 'failed'))
        count += 1
    if (count === this.#badge) return
    this.#badge = count
    app.setBadgeCount(count)
  }
}

/** Plays a tone the way a banner would, so the user can pick one by ear. */
export function playTone(tone: Tone): void {
  if (process.platform !== 'darwin') return
  execFile('afplay', [join(SYSTEM_SOUNDS, `${tone}.aiff`)], (error) => {
    if (error) console.error(`could not play ${tone}:`, error)
  })
}

function filePath(): string {
  return join(app.getPath('userData'), FILE)
}
