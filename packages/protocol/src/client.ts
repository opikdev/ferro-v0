import { type RawData, WebSocket } from 'ws'

import type { Methods, Notifications } from './generated'

export type Method = keyof Methods
export type ParamsOf<M extends Method> = Methods[M]['params']
export type ResultOf<M extends Method> = Methods[M]['result']

/** Something ferrod tells every client unasked, told apart by `method`. */
export type Notice = {
  [N in keyof Notifications]: { method: N; params: Notifications[N] }
}[keyof Notifications]
type ParamsArg<M extends Method> = ParamsOf<M> extends null ? [] : [params: ParamsOf<M>]

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
const PROTOCOL_ERROR_CLOSE_CODE = 1002

export interface ConnectOptions {
  requestTimeoutMs?: number
}

/** An error ferrod answered a request with. */
export class RpcError extends Error {
  override readonly name = 'RpcError'

  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message)
  }
}

interface Pending {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

interface Reply {
  id: number
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

function isReply(value: unknown): value is Reply {
  if (typeof value !== 'object' || value === null) return false
  if (!('id' in value) || typeof value.id !== 'number') return false
  if (!('error' in value)) return 'result' in value
  const { error } = value
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'number' &&
    'message' in error &&
    typeof error.message === 'string'
  )
}

function noticeOf(value: unknown): Notice | undefined {
  if (typeof value !== 'object' || value === null || 'id' in value) return undefined
  if (!('method' in value) || typeof value.method !== 'string') return undefined
  const params = 'params' in value ? value.params : null
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generated Notifications table is the contract for what ferrod sends
  return { method: value.method, params } as Notice
}

function textOf(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  return data.toString('utf8')
}

/** A JSON-RPC connection to ferrod over its unix socket. */
export class FerroClient {
  readonly #socket: WebSocket
  readonly #requestTimeoutMs: number
  readonly #pending = new Map<number, Pending>()
  readonly #noticeListeners = new Set<(notice: Notice) => void>()
  #nextId = 1
  #lastError: Error | undefined
  /** Settles when the connection closes, for any reason. */
  readonly closed: Promise<void>

  private constructor(socket: WebSocket, requestTimeoutMs: number) {
    this.#socket = socket
    this.#requestTimeoutMs = requestTimeoutMs
    socket.on('message', (data) => this.#receive(data))
    socket.on('error', (error) => {
      this.#lastError = error
    })
    this.closed = new Promise((resolve) => {
      socket.once('close', () => {
        const reason = this.#lastError?.message ?? 'the connection closed'
        this.#rejectAll(new Error(`lost ferrod: ${reason}`))
        resolve()
      })
    })
  }

  static connect(socketPath: string, options: ConnectOptions = {}): Promise<FerroClient> {
    const timeout = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws+unix:${socketPath}:/`)
      socket.once('error', reject)
      socket.once('open', () => {
        socket.off('error', reject)
        resolve(new FerroClient(socket, timeout))
      })
    })
  }

  request<M extends Method>(method: M, ...[params]: ParamsArg<M>): Promise<ResultOf<M>> {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generated Methods table is the contract for what ferrod returns
    return this.call(method, params) as Promise<ResultOf<M>>
  }

  /** `request` without its types, for forwarding a request typed elsewhere; ferrod checks the params. */
  call(method: Method, params: unknown): Promise<unknown> {
    const id = this.#nextId++
    const message = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    return new Promise((resolve, reject) => {
      if (this.#socket.readyState !== WebSocket.OPEN) {
        reject(new Error(`cannot call ${method}: not connected to ferrod`))
        return
      }
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`ferrod did not answer ${method} within ${this.#requestTimeoutMs} ms`))
      }, this.#requestTimeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
      this.#socket.send(message, (error) => {
        if (error) this.#settle(id, (pending) => pending.reject(error))
      })
    })
  }

  /** Calls `listener` with every notification until the returned function is called. */
  onNotice(listener: (notice: Notice) => void): () => void {
    this.#noticeListeners.add(listener)
    return () => this.#noticeListeners.delete(listener)
  }

  close(): Promise<void> {
    this.#socket.close()
    return this.closed
  }

  #receive(data: RawData): void {
    let reply: unknown
    try {
      reply = JSON.parse(textOf(data))
    } catch (error) {
      this.#failProtocol(`ferrod sent unreadable JSON: ${String(error)}`)
      return
    }
    const notice = noticeOf(reply)
    if (notice) {
      for (const listener of this.#noticeListeners) listener(notice)
      return
    }
    if (!isReply(reply)) {
      this.#failProtocol('ferrod sent a reply that is not a JSON-RPC response')
      return
    }
    this.#settle(reply.id, (pending) => {
      if (reply.error) {
        pending.reject(new RpcError(reply.error.code, reply.error.message, reply.error.data))
      } else {
        pending.resolve(reply.result)
      }
    })
  }

  #failProtocol(reason: string): void {
    this.#lastError = new Error(reason)
    this.#socket.close(PROTOCOL_ERROR_CLOSE_CODE)
  }

  #settle(id: number, finish: (pending: Pending) => void): void {
    const pending = this.#pending.get(id)
    if (!pending) return
    this.#pending.delete(id)
    clearTimeout(pending.timer)
    finish(pending)
  }

  #rejectAll(error: Error): void {
    for (const id of this.#pending.keys()) {
      this.#settle(id, (pending) => pending.reject(error))
    }
  }
}
