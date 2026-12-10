import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type RawData, type WebSocket, WebSocketServer } from 'ws'

import { FerroClient, type Notice, RpcError } from './client'

interface Incoming {
  id: number
  method: string
  params?: unknown
}

function incoming(data: RawData): Incoming {
  if (Array.isArray(data) || data instanceof ArrayBuffer) throw new Error('expected one text frame')
  return JSON.parse(data.toString('utf8')) as Incoming
}

let dir: string
let socketPath: string
let http: Server | undefined
let server: WebSocketServer | undefined

function serve(answer: (request: Incoming, socket: WebSocket) => void): Promise<void> {
  const listening = createServer()
  http = listening
  server = new WebSocketServer({ server: listening })
  server.on('connection', (socket) => {
    socket.on('message', (data: RawData) => answer(incoming(data), socket))
  })
  return new Promise((resolve) => listening.listen(socketPath, resolve))
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ferro-client-'))
  socketPath = join(dir, 'ferrod.sock')
  http = undefined
  server = undefined
})

afterEach(async () => {
  const [ws, listening] = [server, http]
  if (ws) {
    for (const socket of ws.clients) socket.terminate()
    await new Promise((resolve) => ws.close(resolve))
  }
  if (listening) await new Promise((resolve) => listening.close(resolve))
  await rm(dir, { recursive: true, force: true })
})

describe('FerroClient', () => {
  it('resolves a request with the result for its id', async () => {
    await serve((request, socket) => {
      socket.send(
        JSON.stringify({
          jsonrpc: '2.0',
          id: request.id,
          result: { version: '0.1.0', protocol: 1, pid: 7 },
        }),
      )
    })
    const client = await FerroClient.connect(socketPath)

    await expect(client.request('daemon.version')).resolves.toEqual({
      version: '0.1.0',
      protocol: 1,
      pid: 7,
    })
    await client.close()
  })

  it('sends the JSON-RPC envelope without params for parameterless methods', async () => {
    let received: unknown
    await serve((request, socket) => {
      received = request
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: null }))
    })
    const client = await FerroClient.connect(socketPath)

    await client.request('daemon.shutdown')

    expect(received).toEqual({ jsonrpc: '2.0', id: 1, method: 'daemon.shutdown' })
    await client.close()
  })

  it('rejects with the error ferrod answered', async () => {
    await serve((request, socket) => {
      socket.send(
        JSON.stringify({
          jsonrpc: '2.0',
          id: request.id,
          error: { code: -32601, message: 'method not found: daemon.version' },
        }),
      )
    })
    const client = await FerroClient.connect(socketPath)

    const failure = client.request('daemon.version')

    await expect(failure).rejects.toBeInstanceOf(RpcError)
    await expect(failure).rejects.toMatchObject({ code: -32601 })
    await client.close()
  })

  it('rejects requests still waiting when the connection drops', async () => {
    await serve((_request, socket) => socket.terminate())
    const client = await FerroClient.connect(socketPath)

    await expect(client.request('daemon.version')).rejects.toThrow(/lost ferrod/)
    await client.closed
  })

  it('rejects a request ferrod never answers', async () => {
    await serve(() => {})
    const client = await FerroClient.connect(socketPath, { requestTimeoutMs: 20 })

    await expect(client.request('daemon.version')).rejects.toThrow(/within 20 ms/)
    await client.close()
  })

  it('drops the connection when ferrod sends something that is not a response', async () => {
    await serve((_request, socket) => socket.send(JSON.stringify({ hello: 'world' })))
    const client = await FerroClient.connect(socketPath)

    await expect(client.request('daemon.version')).rejects.toThrow(/not a JSON-RPC response/)
  })

  it('passes notifications to listeners and still pairs replies with requests', async () => {
    const delta = {
      method: 'thread.delta',
      params: { thread: 't1', turn: 'u1', item: 'm1:0', text: 'hi' },
    } as const
    await serve((request, socket) => {
      socket.send(JSON.stringify({ jsonrpc: '2.0', ...delta }))
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: null }))
    })
    const client = await FerroClient.connect(socketPath)
    const notices: Notice[] = []
    client.onNotice((notice) => notices.push(notice))

    await expect(client.request('daemon.shutdown')).resolves.toBeNull()

    expect(notices).toEqual([delta])
    await client.close()
  })

  it('fails to connect when no daemon is listening', async () => {
    await expect(FerroClient.connect(socketPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses requests after the connection is closed', async () => {
    await serve(() => {})
    const client = await FerroClient.connect(socketPath)
    await client.close()

    await expect(client.request('daemon.version')).rejects.toThrow(/not connected/)
  })
})
