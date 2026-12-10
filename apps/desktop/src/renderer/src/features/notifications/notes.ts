import type { Thread, ThreadState } from '@ferro/protocol'

/** What a note is about; each can be turned off in Settings. */
export type NoteKind = 'asks' | 'ready' | 'stopped' | 'budget' | 'finished'

export interface Note {
  kind: NoteKind
  text: string
}

/** Starts the budget stop's reason, which is how the line tells it from other stops. */
const BUDGET_STOP = "Today's budget is spent"

/** What changed for the user when a thread moved from `before` to where it is now, if anything. */
export function noteFor(before: ThreadState | undefined, thread: Thread): Note | null {
  if (before === undefined || before === thread.state) return null
  const { line } = thread
  switch (thread.state) {
    case 'needsYou':
      switch (line?.gate?.type) {
        case 'ship':
          return { kind: 'ready', text: 'Ready to ship' }
        case 'merge':
          return { kind: 'ready', text: 'Ready to merge' }
        case 'stuck':
          return line.gate.reason.startsWith(BUDGET_STOP)
            ? { kind: 'budget', text: "Paused: today's budget is spent" }
            : { kind: 'stopped', text: line.gate.reason }
        case undefined:
          return { kind: 'asks', text: 'Waiting for your answer' }
      }
      break
    case 'failed':
      return { kind: 'stopped', text: 'Stopped with an error' }
    case 'idle':
      if (before !== 'running') return null
      if (line?.stage === 'done') return { kind: 'finished', text: 'Merged' }
      return line ? null : { kind: 'finished', text: 'Finished' }
    case 'running':
      return null
  }
}

export function attention(kind: NoteKind): boolean {
  return kind !== 'finished'
}
