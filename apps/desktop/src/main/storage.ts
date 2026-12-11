import { app, session } from 'electron'

/** Long enough for the storage process to write what was flushed before the app goes. */
const FLUSH_GRACE_MS = 200
const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const

function flush(): void {
  session.defaultSession.flushStorageData()
}

/**
 * Chromium writes the window's localStorage (sidebar, layout, drafts) to disk lazily, so a quit,
 * a kill or a crash lost the last few seconds of changes. Flushing whenever the window loses focus
 * and on the way out keeps what the user left.
 */
export function keepStorageOnExit(): void {
  app.on('browser-window-blur', flush)
  app.on('will-quit', flush)
  for (const signal of STOP_SIGNALS) {
    process.on(signal, () => {
      flush()
      setTimeout(() => app.exit(0), FLUSH_GRACE_MS)
    })
  }
}
