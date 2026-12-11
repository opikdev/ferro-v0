import { type ChildProcess, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import type { Readable, Writable } from 'node:stream'

import type { Notice, Terminal, TerminalScrollback } from '@ferro/protocol'

import { SAMPLE_REPO } from './sample-files'
import { isSampleThread, sampleThreadTitle } from './samples'

const SHELL = process.env.SHELL || '/bin/zsh'
const DEFAULT_SIZE = { cols: 80, rows: 24 }
/** As in ferrod: the first few addresses a server prints. */
const MAX_URLS = 4
// An address ends where the colour escape after it starts.
// oxlint-disable-next-line no-control-regex
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s'"\u001b]*/g
const NO_DEV_SCRIPT =
  'Ferro found no dev server command. It looks for `dev = "…"` in .ferro/project.toml, then a dev or start script in package.json.'

/**
 * What sample threads' dev servers run: one serves the sample repo, one crashes, the rest have
 * no command, so each of the card's states can be seen.
 */
const DEV_SERVERS: Record<string, string> = {
  'Dark mode for settings':
    'echo "  ➜  Local:   http://localhost:$PORT/"; exec python3 -u -m http.server "$PORT" --bind 127.0.0.1',
  'Fix token refresh race': [
    'echo "> acme@0.4.2 dev"',
    'sleep 1',
    'printf "\\033[31mError: Cannot find module ./token-store\\033[0m\\n"',
    'echo "    at load (src/auth/refresh.ts:42:17)"',
    'echo "    at main (src/main.ts:8:3)"',
    'exit 1',
  ].join('; '),
}

/**
 * Runs a program on a terminal of its own and copies bytes both ways. A line of "cols rows" on
 * fd 3 resizes it, which also tells the program; fd 4 hears "1" or "0" as a command starts or
 * ends in a shell. Node gives children sockets, which `script` refuses, and a native pty module
 * isn't worth it for samples.
 */
const PTY_BRIDGE = `
import fcntl, os, select, signal, struct, sys, termios
cols, rows, program = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3:]
pid, master = os.forkpty()
if pid == 0:
    os.execvp(program[0], program)
signal.signal(signal.SIGTERM, lambda *_: os.kill(pid, signal.SIGHUP))
def size(c, r):
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
def write_all(fd, data):
    while data:
        data = data[os.write(fd, data):]
size(cols, rows)
# Input waits here until the program reads it, so a big paste can't stall its echo coming back.
os.set_blocking(master, False)
watched, pending, busy, typed = [master, 0, 3], b'', False, b''
while True:
    ready, writable, _ = select.select(watched, [master] if typed else [], [], 0.5)
    if master in ready:
        try:
            data = os.read(master, 65536)
        except BlockingIOError:
            data = None
        except OSError:
            break
        if data == b'':
            break
        if data:
            write_all(1, data)
    if master in writable:
        try:
            typed = typed[os.write(master, typed):]
        except BlockingIOError:
            pass
    if 0 in ready:
        data = os.read(0, 65536)
        if not data:
            break
        typed += data
    if 3 in ready:
        data = os.read(3, 1024)
        if not data:
            watched.remove(3)
        pending += data
        while b'\\n' in pending:
            line, pending = pending.split(b'\\n', 1)
            c, r = map(int, line.split())
            size(c, r)
    try:
        now = os.tcgetpgrp(master) != pid
    except OSError:
        now = False
    if now != busy:
        busy = now
        write_all(4, b'1\\n' if busy else b'0\\n')
_, status = os.waitpid(pid, 0)
code = os.waitstatus_to_exitcode(status)
sys.exit(128 - code if code < 0 else code)
`

/** One program run in a terminal; a restart starts another in the same terminal. */
interface Run {
  child: ChildProcess
  input: Writable
  control: Writable
  stopping: boolean
}

interface SampleTerminal {
  terminal: Terminal
  run: Run | null
  size: { cols: number; rows: number }
  output: string
  /** Bytes printed so far, which output offsets count in, as ferrod's do. */
  bytes: number
}

const running = new Map<string, SampleTerminal>()
const ports = new Map<string, number>()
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

/** Answers a terminal call for a sample thread with a real program in the repo. */
export async function callSampleTerminal(method: string, params: unknown): Promise<unknown> {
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
      get(params).run?.input.write(text(params, 'data'))
      return null
    case 'terminal.resize': {
      const found = get(params)
      found.size = sizeOf(params)
      found.run?.control.write(`${found.size.cols} ${found.size.rows}\n`)
      return null
    }
    case 'terminal.restart': {
      const found = get(params)
      found.run?.child.kill()
      start(found)
      return found.terminal
    }
    case 'terminal.stop': {
      const { run } = get(params)
      if (run) {
        run.stopping = true
        run.child.kill()
      }
      return null
    }
    case 'terminal.close': {
      const found = get(params)
      running.delete(found.terminal.id)
      found.run?.child.kill()
      return null
    }
    default:
      throw new Error(`sample threads don't answer ${method}`)
  }
}

async function open(
  thread: string,
  purpose: string,
  size: { cols: number; rows: number },
): Promise<Terminal> {
  if (purpose !== 'shell' && purpose !== 'devServer') throw new Error(`no terminal ${purpose}`)
  const existing = [...running.values()].find(
    (each) => each.terminal.thread === thread && each.terminal.purpose === purpose,
  )
  if (existing && !ended(existing.terminal)) return existing.terminal
  const command = purpose === 'shell' ? SHELL : DEV_SERVERS[sampleThreadTitle(thread) ?? '']
  if (command === undefined) throw new Error(NO_DEV_SCRIPT)
  if (existing) running.delete(existing.terminal.id)
  const port = purpose === 'devServer' ? await portFor(thread) : null
  const sample: SampleTerminal = {
    terminal: {
      id: randomUUID(),
      thread,
      purpose,
      command: purpose === 'shell' ? (SHELL.split('/').at(-1) ?? SHELL) : command,
      state: 'starting',
      exitCode: null,
      urls: [],
      port,
      busy: false,
      startedAt: Date.now(),
    },
    run: null,
    size,
    output: '',
    bytes: 0,
  }
  running.set(sample.terminal.id, sample)
  start(sample)
  return sample.terminal
}

/** Starts the terminal's program, afresh: a restart clears what the last run printed. */
function start(sample: SampleTerminal): void {
  const { terminal, size } = sample
  const program = terminal.purpose === 'shell' ? [SHELL, '-i'] : ['/bin/sh', '-c', terminal.command]
  const child = spawn(
    'python3',
    ['-c', PTY_BRIDGE, String(size.cols), String(size.rows), ...program],
    {
      cwd: SAMPLE_REPO,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        ...(terminal.port !== null && { PORT: String(terminal.port) }),
      },
      stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'],
    },
  )
  const [input, stdout, stderr, control, status] = child.stdio
  if (
    !isWritable(input) ||
    !isReadable(stdout) ||
    !isReadable(stderr) ||
    !isWritable(control) ||
    !isReadable(status)
  )
    throw new Error("couldn't start a sample terminal")
  const run: Run = { child, input, control, stopping: false }
  Object.assign(sample, { run, output: '', bytes: 0 })
  Object.assign(terminal, {
    state: terminal.purpose === 'shell' ? 'running' : 'starting',
    exitCode: null,
    urls: [],
    busy: false,
    startedAt: Date.now(),
  } satisfies Partial<Terminal>)
  // Output and exits of a run a restart replaced belong to nobody.
  const current = () => sample.run === run && running.get(terminal.id) === sample
  const changed = () => send?.({ method: 'terminal.updated', params: terminal })

  const print = (data: string) => {
    if (!current()) return
    const offset = sample.bytes
    sample.output += data
    sample.bytes += Buffer.byteLength(data)
    send?.({ method: 'terminal.output', params: { terminal: terminal.id, offset, data } })
    const found = [...data.matchAll(LOCAL_URL)].map(([url]) => url)
    const urls = [...new Set([...terminal.urls, ...found])].slice(0, MAX_URLS)
    if (urls.length !== terminal.urls.length) {
      terminal.urls = urls
      if (terminal.state === 'starting') terminal.state = 'running'
      changed()
    }
  }
  stdout.setEncoding('utf8').on('data', print)
  stderr.setEncoding('utf8').on('data', print)
  status.setEncoding('utf8').on('data', (lines: string) => {
    const busy = lines.trimEnd().endsWith('1')
    if (!current() || terminal.purpose !== 'shell' || busy === terminal.busy) return
    terminal.busy = busy
    changed()
  })
  child.on('exit', (code) => {
    if (!current()) return
    terminal.exitCode = code
    terminal.busy = false
    terminal.state = run.stopping ? 'stopped' : code === 0 ? 'exited' : 'crashed'
    changed()
  })
  changed()
}

/** The thread's dev server port, kept across restarts while it's free, as ferrod does. */
async function portFor(thread: string): Promise<number> {
  const kept = ports.get(thread)
  const port = kept !== undefined && (await isFree(kept)) ? kept : await freePort()
  ports.set(thread, port)
  return port
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no free port')),
      )
    })
  })
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
  })
}

function ended(terminal: Terminal): boolean {
  return terminal.state === 'stopped' || terminal.state === 'exited' || terminal.state === 'crashed'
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

function isWritable(stream: unknown): stream is Writable {
  return typeof stream === 'object' && stream !== null && 'write' in stream
}

function isReadable(stream: unknown): stream is Readable {
  return typeof stream === 'object' && stream !== null && 'setEncoding' in stream
}
