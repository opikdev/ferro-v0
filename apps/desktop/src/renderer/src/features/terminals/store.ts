import type {
  Notice,
  Terminal,
  TerminalId,
  TerminalPurpose,
  TerminalSize,
  ThreadId,
} from '@ferro/protocol'
import { create } from 'zustand'

import { useDaemonStatus } from '@/features/daemon/status'

interface TerminalsState {
  /** Every terminal this window has seen, by id; ended ones stay so their card can say so. */
  terminals: Partial<Record<TerminalId, Terminal>>
}

export const useTerminals = create<TerminalsState>()(() => ({ terminals: {} }))

/** The thread's latest terminal for `purpose`, running or not. */
export function useTerminal(thread: ThreadId, purpose: TerminalPurpose): Terminal | undefined {
  return useTerminals((state) =>
    Object.values(state.terminals).findLast(
      (terminal) => terminal?.thread === thread && terminal.purpose === purpose,
    ),
  )
}

/** A size to start with; the screen fits it to the card once it draws. */
const START_SIZE: TerminalSize = { cols: 80, rows: 24 }

/** Starts the thread's shell or dev server, or finds the one that runs already. */
export async function openTerminal(
  thread: ThreadId,
  purpose: TerminalPurpose,
  size: TerminalSize = START_SIZE,
): Promise<Terminal> {
  const terminal = await window.ferro.request('terminal.open', { thread, purpose, size })
  remember(terminal)
  return terminal
}

/** Learns of the thread's terminals, which ferrod may have started before this window opened. */
export async function loadTerminals(thread: ThreadId): Promise<void> {
  const terminals = await window.ferro.request('terminal.list', { thread })
  for (const terminal of terminals) remember(terminal)
}

export async function closeTerminal(terminal: TerminalId): Promise<void> {
  await window.ferro.request('terminal.close', { terminal })
}

/** Starts the terminal's program again in the same terminal. */
export async function restartTerminal(terminal: TerminalId): Promise<void> {
  remember(await window.ferro.request('terminal.restart', { terminal }))
}

/** Stops the terminal's program; the terminal stays, with what it printed. */
export async function stopTerminal(terminal: TerminalId): Promise<void> {
  await window.ferro.request('terminal.stop', { terminal })
}

export function isEnded(terminal: Terminal): boolean {
  return terminal.state === 'stopped' || terminal.state === 'exited' || terminal.state === 'crashed'
}

/** Keeps the store in step with ferrod; returns a function that stops. */
export function syncTerminals(): () => void {
  const stopNotices = window.ferro.onNotice((notice: Notice) => {
    if (notice.method === 'terminal.updated') remember(notice.params)
  })
  // A new daemon has none of the old one's terminals.
  const stopStatus = useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') {
      useTerminals.setState({ terminals: {} })
    }
  })
  return () => {
    stopNotices()
    stopStatus()
  }
}

export function remember(terminal: Terminal): void {
  useTerminals.setState((state) => ({
    terminals: { ...state.terminals, [terminal.id]: terminal },
  }))
}
