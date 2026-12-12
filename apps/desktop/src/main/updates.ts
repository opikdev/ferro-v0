import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { app } from 'electron'
import electronUpdater from 'electron-updater'

import type { UpdateStatus } from '../shared/api'
import { saveWhatsNew } from './whats-new'

const { autoUpdater } = electronUpdater

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
/** A check of its own accord says it failed only after this many in a row: one is often a blip. */
const FAILURES_SHOWN = 2
/** Dev only: FERRO_SAMPLE_UPDATE=1 walks the pill through a download, for trying it out. */
const SAMPLE_VERSION = '1.5.0'
const SAMPLE_STEP_MS = 400
const SAMPLE_START_MS = 3000
const PERCENT_STEP = 10
// electron-builder writes this only into builds that name a feed to publish to.
const FEED_CONFIG = 'app-update.yml'

/** Whether this build can update itself: only a packaged build that knows where to look. */
export function canUpdate(): boolean {
  return app.isPackaged && existsSync(join(process.resourcesPath, FEED_CONFIG))
}

function sampleUpdates(): boolean {
  return !app.isPackaged && process.env.FERRO_SAMPLE_UPDATE === '1'
}

/** Downloads new versions in the background; one installs when Ferro restarts or quits. */
export class Updates {
  #status: UpdateStatus = { state: 'off' }
  #listeners = new Set<(status: UpdateStatus) => void>()
  #failures = 0
  /** The user asked for this check, so a failure shows at once. */
  #asked = false
  readonly #beforeRestart: () => Promise<void>

  /** `beforeRestart` runs before restarting into a new version, in place of asking to quit. */
  constructor(beforeRestart: () => Promise<void>) {
    this.#beforeRestart = beforeRestart
  }

  get status(): UpdateStatus {
    return this.#status
  }

  onStatus(listener: (status: UpdateStatus) => void): void {
    this.#listeners.add(listener)
  }

  start(): void {
    if (sampleUpdates()) {
      this.#sample()
      return
    }
    if (!canUpdate()) return
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.on('checking-for-update', () => this.#set({ state: 'checking' }))
    autoUpdater.on('update-not-available', () => this.#set({ state: 'idle' }))
    autoUpdater.on('download-progress', ({ percent }) =>
      this.#set({ state: 'downloading', percent: Math.round(percent) }),
    )
    autoUpdater.on('update-downloaded', ({ version, releaseNotes }) => {
      saveWhatsNew(version, releaseNotes).catch((error: unknown) =>
        console.error('could not keep the release notes:', error),
      )
      this.#set({ state: 'ready', version })
    })
    autoUpdater.on('error', (error) => this.#failed(error.message))
    this.#set({ state: 'idle' })
    this.check()
    setInterval(() => this.check(), CHECK_EVERY_MS)
  }

  /** Checks now; `asked` when the user asked, so a failure shows the first time. */
  check(asked = false): void {
    // A downloaded update waits for a restart; checking again would only download it again.
    if (this.#status.state === 'off' || this.#status.state === 'ready') return
    this.#asked = asked
    if (sampleUpdates()) {
      this.#set({ state: 'checking' })
      setTimeout(() => this.#set({ state: 'idle' }), SAMPLE_STEP_MS)
      return
    }
    autoUpdater.checkForUpdates().catch((error: unknown) => {
      this.#failed(error instanceof Error ? error.message : String(error))
    })
  }

  async install(): Promise<void> {
    if (this.#status.state !== 'ready') return
    if (sampleUpdates()) {
      console.info('sample update: a real build would restart into', SAMPLE_VERSION)
      return
    }
    await this.#beforeRestart()
    autoUpdater.quitAndInstall()
  }

  #failed(message: string): void {
    this.#failures += 1
    if (this.#asked || this.#failures >= FAILURES_SHOWN) this.#set({ state: 'failed', message })
    else this.#set({ state: 'idle' })
  }

  #set(status: UpdateStatus): void {
    if (status.state !== 'failed' && status.state !== 'checking') this.#failures = 0
    if (status.state !== 'checking') this.#asked = false
    this.#status = status
    for (const listener of this.#listeners) listener(status)
  }

  /** Walks through a download that never happens, so the pill can be seen in every state. */
  #sample(): void {
    this.#set({ state: 'idle' })
    let percent = 0
    const step = () => {
      if (percent > 100) {
        this.#set({ state: 'ready', version: SAMPLE_VERSION })
        return
      }
      this.#set({ state: 'downloading', percent })
      percent += PERCENT_STEP
      setTimeout(step, SAMPLE_STEP_MS)
    }
    setTimeout(step, SAMPLE_START_MS)
  }
}
