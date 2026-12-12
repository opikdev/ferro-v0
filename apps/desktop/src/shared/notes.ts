import type { BudgetWarned, Thread, ThreadState } from '@ferro/protocol'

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

/** What a budget warning says; `thread` is the title of the thread whose own cap it is. */
export function budgetNote(warned: BudgetWarned, thread?: string): { title: string; text: string } {
  return warned.thread === null
    ? { title: "Today's budget", text: `${warned.percent}% of it is spent` }
    : { title: thread ?? 'A thread', text: `${warned.percent}% of its budget is spent` }
}

/** How loud a kind of note is. A banner shows only while Ferro is in the background. */
export type Delivery = 'bannerAndSound' | 'banner' | 'inApp' | 'off'

export const DELIVERIES: readonly { value: Delivery; label: string }[] = [
  { value: 'bannerAndSound', label: 'Banner and sound' },
  { value: 'banner', label: 'Banner' },
  { value: 'inApp', label: 'In the app only' },
  { value: 'off', label: 'Off' },
]

/** macOS system sounds a banner can play, so Focus and Do Not Disturb silence them too. */
export const TONES = ['Glass', 'Ping', 'Pop', 'Tink', 'Hero', 'Submarine'] as const
export type Tone = (typeof TONES)[number]

export interface NotePrefs {
  delivery: Record<NoteKind, Delivery>
  tone: Tone
  /** Until when no banner, sound or note shows, in ms since the epoch; null when not muted. */
  mutedUntil: number | null
}

/** How long "Mute for an hour" mutes. */
export const MUTE_MS = 60 * 60 * 1000

export function isMuted(prefs: NotePrefs, now = Date.now()): boolean {
  return prefs.mutedUntil !== null && now < prefs.mutedUntil
}

export const DEFAULT_PREFS: NotePrefs = {
  delivery: {
    asks: 'bannerAndSound',
    ready: 'banner',
    stopped: 'banner',
    budget: 'banner',
    finished: 'inApp',
  },
  tone: 'Glass',
  mutedUntil: null,
}

/** The prefs in `value`, with the defaults for anything missing or unknown. */
export function readPrefs(value: unknown): NotePrefs {
  const given = typeof value === 'object' && value !== null ? value : {}
  const delivery = 'delivery' in given && typeof given.delivery === 'object' ? given.delivery : {}
  const tone = 'tone' in given ? given.tone : undefined
  const mutedUntil = 'mutedUntil' in given ? given.mutedUntil : undefined
  const pick = (kind: NoteKind): Delivery => {
    const chosen = delivery !== null && kind in delivery ? Reflect.get(delivery, kind) : undefined
    return DELIVERIES.find((each) => each.value === chosen)?.value ?? DEFAULT_PREFS.delivery[kind]
  }
  return {
    delivery: {
      asks: pick('asks'),
      ready: pick('ready'),
      stopped: pick('stopped'),
      budget: pick('budget'),
      finished: pick('finished'),
    },
    tone: TONES.find((each) => each === tone) ?? DEFAULT_PREFS.tone,
    mutedUntil: typeof mutedUntil === 'number' && Number.isFinite(mutedUntil) ? mutedUntil : null,
  }
}
