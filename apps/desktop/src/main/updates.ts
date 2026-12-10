import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { app } from 'electron'
import electronUpdater from 'electron-updater'

import type { UpdateStatus } from '../shared/api'

const { autoUpdater } = electronUpdater

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
// electron-builder writes this only into builds that name a feed to publish to.
const FEED_CONFIG = 'app-update.yml'

/** Downloads new versions in the background; one installs when Ferro restarts or quits. */
/** Whether this build can update itself: only a packaged build that knows where to look. */
export function canUpdate(): boolean {
  return app.isPackaged && existsSync(join(process.resourcesPath, FEED_CONFIG))
}

export class Updates {
  #status: UpdateStatus = { state: 'off' }
  #listeners = new Set<(status: UpdateStatus) => void>()

  get status(): UpdateStatus {
    return this.#status
  }

  onStatus(listener: (status: UpdateStatus) => void): void {
    this.#listeners.add(listener)
  }

  start(): void {
    if (!canUpdate()) return
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.on('checking-for-update', () => this.#set({ state: 'checking' }))
    autoUpdater.on('update-not-available', () => this.#set({ state: 'idle' }))
    autoUpdater.on('download-progress', ({ percent }) =>
      this.#set({ state: 'downloading', percent: Math.round(percent) }),
    )
    autoUpdater.on('update-downloaded', ({ version }) => this.#set({ state: 'ready', version }))
    autoUpdater.on('error', (error) => this.#set({ state: 'failed', message: error.message }))
    this.#set({ state: 'idle' })
    this.check()
    setInterval(() => this.check(), CHECK_EVERY_MS)
  }

  check(): void {
    // A downloaded update waits for a restart; checking again would only download it again.
    if (this.#status.state === 'off' || this.#status.state === 'ready') return
    autoUpdater.checkForUpdates().catch((error: unknown) => {
      this.#set({
        state: 'failed',
        message: error instanceof Error ? error.message : String(error),
      })
    })
  }

  install(): void {
    if (this.#status.state === 'ready') autoUpdater.quitAndInstall()
  }

  #set(status: UpdateStatus): void {
    this.#status = status
    for (const listener of this.#listeners) listener(status)
  }
}
