import { app, BrowserWindow, Notification } from 'electron'

import type { SystemNote } from '../shared/api'

const MAX_TEXT = 300

// Kept so click handlers outlive garbage collection, and so a thread's newer note replaces its last.
const shown = new Map<string, Notification>()

/** Shows a system notification; clicking it brings the window forward on the note's thread. */
export function notify(note: SystemNote, opened: (thread: string) => void): void {
  if (!Notification.isSupported()) return
  shown.get(note.thread)?.close()
  const notification = new Notification({
    title: note.title.slice(0, MAX_TEXT),
    body: note.body.slice(0, MAX_TEXT),
  })
  notification.on('click', () => {
    shown.delete(note.thread)
    const [window] = BrowserWindow.getAllWindows()
    if (window) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    opened(note.thread)
  })
  notification.on('close', () => {
    if (shown.get(note.thread) === notification) shown.delete(note.thread)
  })
  shown.set(note.thread, notification)
  notification.show()
}

/** How many threads wait for the user, on the Dock icon. */
export function setBadge(count: number): void {
  app.dock?.setBadge(count > 0 ? String(count) : '')
}

export function isSystemNote(value: unknown): value is SystemNote {
  return (
    typeof value === 'object' &&
    value !== null &&
    'thread' in value &&
    typeof value.thread === 'string' &&
    'title' in value &&
    typeof value.title === 'string' &&
    'body' in value &&
    typeof value.body === 'string'
  )
}
