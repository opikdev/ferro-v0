import { type ChildProcess, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { Readable, Writable } from 'node:stream'

import type { Notice, Terminal, TerminalScrollback } from '@ferro/protocol'

import { SAMPLE_REPO } from './sample-files'
import { isSampleThread } from './samples'

const SHELL = process.env.SHELL || '/bin/zsh'
const DEFAULT_SIZE = { cols: 80, rows: 24 }

/**
 * Runs the shell on a terminal of its own and copies bytes both ways. A line of "cols rows" on
 * fd 3 resizes it, which also tells the shell. Node gives children sockets, which `script`
 * refuses, and a native pty module isn't worth it for samples.
 */
const PTY_BRIDGE = `
import fcntl, os, select, struct, sys, termios
shell, cols, rows = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
pid, master = os.forkpty()
if pid == 0:
    os.execvp(shell, [shell, '-i'])
def size(c, r):
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
def write_all(fd, data):
    while data:
        data = data[os.write(fd, data):]
size(cols, rows)
watched, pending = [master, 0, 3], b''
while True:
    ready = select.select(watched, [], [])[0]
    if master in ready:
        try:
            data = os.read(master, 65536)
        except OSError:
            break
        if not data:
            break
        write_all(1, data)
    if 0 in ready:
        data = os.read(0, 65536)
        if not data:
            break
        write_all(master, data)
    if 3 in ready:
        data = os.read(3, 1024)
        if not data:
            watched.remove(3)
        pending += data
        while b'\\n' in pending:
            line, pending = pending.split(b'\\n', 1)
            c, r = map(int, line.split())
            size(c, r)
_, status = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(status))
`

interface SampleTerminal {
  terminal: Terminal
  child: ChildProcess
  input: Writable
  control: Writable
  output: string
  /** Bytes printed so far, which output offsets count in, as ferrod's do. */
  bytes: number
}

const running = new Map<string, SampleTerminal>()
let send: ((notice: Notice) => void) | undefined

/** Where sample terminals' output and changes go. */
export function startSampleTerminals(broadcast: (notice: Notice) => void): void {
  send = broadcast
}

/** Whether a terminal call is for a sample thread, which ferrod can't open a shell for. */
export function isSampleTerminalCall(method: string, params: unknown): boolean {
  if (!method.startsWith('terminal.')) return false
  const thread = field(params, 'thread')
  if (thread !== undefined) return isSampleThread(thread)
  const id = field(params, 'terminal')
  return typeof id === 'string' && running.has(id)
}

/** Answers a terminal call for a sample thread with a real shell in the repo. */
export function callSampleTerminal(method: string, params: unknown): unknown {
  switch (method) {
    case 'terminal.open':
      return open(text(params, 'thread'), text(params, 'purpose'), sizeOf(params))
    case 'terminal.list':
      return [...running.values()]
        .map((each) => each.terminal)
        .filter((terminal) => terminal.thread === field(params, 'thread'))
    case 'terminal.scrollback': {
      const found = get(params)
      return { data: found.output, end: found.bytes } satisfies TerminalScrollback
    }
    case 'terminal.write':
      get(params).input.write(text(params, 'data'))
      return null
    case 'terminal.resize': {
      const { cols, rows } = sizeOf(params)
      get(params).control.write(`${cols} ${rows}\n`)
      return null
    }
    case 'terminal.close':
      get(params).child.kill()
      return null
    default:
      throw new Error(`sample threads don't answer ${method}`)
  }
}

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

function text(params: unknown, key: string): string {
  const value = field(params, key)
  if (typeof value !== 'string') throw new Error(`${key} must be text`)
  return value
}

function sizeOf(params: unknown): { cols: number; rows: number } {
  const cols = Math.floor(Number(field(field(params, 'size'), 'cols')))
  const rows = Math.floor(Number(field(field(params, 'size'), 'rows')))
  return cols > 0 && rows > 0 ? { cols, rows } : DEFAULT_SIZE
}

function get(params: unknown): SampleTerminal {
  const id = field(params, 'terminal')
  const found = typeof id === 'string' ? running.get(id) : undefined
  if (!found) throw new Error(`no sample terminal ${String(id)}`)
  return found
}

function open(thread: string, purpose: string, size: { cols: number; rows: number }): Terminal {
  if (purpose !== 'shell') throw new Error('Sample threads have no dev server to run.')
  const existing = [...running.values()].find(
    (each) => each.terminal.thread === thread && !each.terminal.ended,
  )
  if (existing) return existing.terminal
  const child = spawn('python3', ['-c', PTY_BRIDGE, SHELL, String(size.cols), String(size.rows)], {
    cwd: SAMPLE_REPO,
    env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  })
  const [input, stdout, stderr, control] = child.stdio
  if (!isWritable(input) || !isReadable(stdout) || !isReadable(stderr) || !isWritable(control))
    throw new Error("couldn't start a sample shell")
  const terminal: Terminal = {
    id: randomUUID(),
    thread,
    purpose,
    command: SHELL.split('/').at(-1) ?? SHELL,
    exitCode: null,
    ended: false,
    url: null,
  }
  const sample: SampleTerminal = { terminal, child, input, control, output: '', bytes: 0 }
  running.set(terminal.id, sample)
  const print = (data: string) => {
    const offset = sample.bytes
    sample.output += data
    sample.bytes += Buffer.byteLength(data)
    send?.({ method: 'terminal.output', params: { terminal: terminal.id, offset, data } })
  }
  stdout.setEncoding('utf8').on('data', print)
  stderr.setEncoding('utf8').on('data', print)
  child.on('exit', (code) => {
    terminal.ended = true
    terminal.exitCode = code
    send?.({ method: 'terminal.updated', params: terminal })
  })
  send?.({ method: 'terminal.updated', params: terminal })
  return terminal
}

function isWritable(stream: unknown): stream is Writable {
  return typeof stream === 'object' && stream !== null && 'write' in stream
}

function isReadable(stream: unknown): stream is Readable {
  return typeof stream === 'object' && stream !== null && 'setEncoding' in stream
}
