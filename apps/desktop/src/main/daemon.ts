// Connecting, reconnecting and polling for a fresh daemon are sequential by design.
/* oxlint-disable no-await-in-loop */

import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import {
  FerroClient,
  type Method,
  type Notice,
  type ParamsOf,
  PROTOCOL_VERSION,
  type ResultOf,
  type VersionInfo,
} from '@ferro/protocol'

import type { DaemonStatus } from '../shared/api'

const SOCKET_NAME = 'ferrod.sock'
const RECONNECT_DELAYS_MS = [50, 100, 250, 500, 1000, 2000, 3000]
/** Failed attempts before the window is told ferrod is unavailable; earlier ones are routine. */
const ATTEMPTS_BEFORE_UNAVAILABLE = 4
const SPAWN_WAIT_MS = 5000
const SPAWN_POLL_MS = 50
const NOT_LISTENING = new Set(['ENOENT', 'ECONNREFUSED'])

export interface DaemonOptions {
  /** Ferro's folder; ferrod is started with it as `FERRO_HOME`. */
  home: string
  binary: string
  /** The app's version; a daemon reporting another one is replaced. */
  version: string
  /** Replace whatever daemon is running on the first connect, so dev builds pick up a rebuilt ferrod. */
  replaceRunning: boolean
}

type Listener = (status: DaemonStatus) => void
type NoticeListener = (notice: Notice) => void

/** Keeps the app connected to ferrod: starts it when it isn't running and reconnects when it goes away. */
export class Daemon {
  readonly #options: DaemonOptions
  readonly #listeners = new Set<Listener>()
  readonly #noticeListeners = new Set<NoticeListener>()
  #status: DaemonStatus = { state: 'starting' }
  #client: FerroClient | undefined
  #replaceRunning: boolean
  #stopped = false
  #interruptWait = new AbortController()

  constructor(options: DaemonOptions) {
    this.#options = options
    this.#replaceRunning = options.replaceRunning
  }

  get status(): DaemonStatus {
    return this.#status
  }

  onStatus(listener: Listener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Every notification from whichever ferrod is connected. */
  onNotice(listener: NoticeListener): () => void {
    this.#noticeListeners.add(listener)
    return () => this.#noticeListeners.delete(listener)
  }

  request<M extends Method>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>> {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generated Methods table is the contract for what ferrod returns
    return this.call(method, params) as Promise<ResultOf<M>>
  }

  /** Forwards a request to ferrod. */
  call(method: Method, params: unknown): Promise<unknown> {
    if (!this.#client) return Promise.reject(new Error("Ferro isn't connected to its daemon yet"))
    return this.#client.call(method, params)
  }

  start(): void {
    this.#run().catch((error: unknown) => {
      this.#setStatus({ state: 'unavailable', reason: describe(error) })
    })
  }

  /** Skips the wait before the next attempt. */
  retry(): void {
    this.#interruptWait.abort()
  }

  async stop(): Promise<void> {
    this.#stopped = true
    this.#interruptWait.abort()
    await this.#client?.close()
  }

  async #run(): Promise<void> {
    let failures = 0
    while (!this.#stopped) {
      try {
        const { client, info } = await this.#connect()
        failures = 0
        this.#client = client
        const stopForwarding = client.onNotice((notice) => {
          for (const listener of this.#noticeListeners) listener(notice)
        })
        this.#setStatus({ state: 'connected', version: info.version, pid: info.pid })
        await client.closed
        stopForwarding()
        this.#client = undefined
        if (!this.#stopped) this.#setStatus({ state: 'starting' })
      } catch (error) {
        failures += 1
        if (failures >= ATTEMPTS_BEFORE_UNAVAILABLE) {
          this.#setStatus({ state: 'unavailable', reason: describe(error) })
        }
        await this.#wait(RECONNECT_DELAYS_MS[failures - 1] ?? RECONNECT_DELAYS_MS.at(-1) ?? 0)
      }
    }
  }

  async #connect(): Promise<{ client: FerroClient; info: VersionInfo }> {
    const client = await this.#open()
    let info: VersionInfo
    try {
      info = await client.request('daemon.version')
    } catch (error) {
      await client.close()
      throw error
    }
    const matches = info.protocol === PROTOCOL_VERSION && info.version === this.#options.version
    if (matches && !this.#replaceRunning) return { client, info }

    this.#replaceRunning = false
    await client.request('daemon.shutdown')
    await client.closed
    throw new Error(
      `replaced ferrod ${info.version} (protocol ${info.protocol}) with ${this.#options.version}`,
    )
  }

  async #open(): Promise<FerroClient> {
    const socket = join(this.#options.home, SOCKET_NAME)
    try {
      return await FerroClient.connect(socket)
    } catch (error) {
      if (!isNotListening(error)) throw error
    }
    await this.#spawn()
    const deadline = Date.now() + SPAWN_WAIT_MS
    for (;;) {
      try {
        return await FerroClient.connect(socket)
      } catch (error) {
        if (!isNotListening(error) || Date.now() > deadline) throw error
        await sleep(SPAWN_POLL_MS)
      }
    }
  }

  #spawn(): Promise<void> {
    const { binary, home } = this.#options
    return new Promise((resolve, reject) => {
      const child = spawn(binary, [], {
        detached: true,
        stdio: 'ignore',
        env: { ...process.env, FERRO_HOME: home },
      })
      child.once('error', (error) =>
        reject(new Error(`could not start ${binary}: ${error.message}`)),
      )
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
  }

  async #wait(ms: number): Promise<void> {
    this.#interruptWait = new AbortController()
    try {
      await sleep(ms, undefined, { signal: this.#interruptWait.signal })
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) throw error
    }
  }

  #setStatus(status: DaemonStatus): void {
    this.#status = status
    for (const listener of this.#listeners) listener(status)
  }
}

function isNotListening(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    NOT_LISTENING.has(error.code)
  )
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
