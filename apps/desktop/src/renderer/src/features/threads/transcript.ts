import type {
  Attachment,
  ContextUsage,
  EventBody,
  Item,
  ItemDelta,
  Millis,
  PromptSource,
  ThreadEvent,
  ThreadId,
  TurnId,
  TurnStatus,
} from '@ferro/protocol'

/** What the line did after a turn: checks, review, shipping, CI, merging, or stopping. */
export type LineNote = Exclude<
  EventBody,
  {
    type:
      | 'turnStarted'
      | 'steered'
      | 'item'
      | 'context'
      | 'turnEnded'
      | 'turnsRewound'
      | 'forked'
      | 'setupStarted'
      | 'setupSkipped'
      | 'setupRan'
      | 'setupUntrusted'
  }
> & { at: Millis }

/**
 * The project's setup command before the agent started in the new worktree: that it runs, how it
 * ran, that the user skipped it, or that it waits for the user's trust.
 */
export type SetupNote = Extract<
  EventBody,
  { type: 'setupStarted' | 'setupSkipped' | 'setupRan' | 'setupUntrusted' }
> & {
  at: Millis
}

/** A message the user added while the turn ran, which the agent read at its next step. */
export interface Steer {
  prompt: string
  attachments: readonly Attachment[]
  at: Millis
  /** How many of the turn's items came before it. */
  before: number
}

/** When an item first showed and when it stopped running, from the times its events were logged. */
export interface ItemTime {
  start: Millis
  end: Millis | null
}

export interface Turn {
  id: TurnId
  prompt: string
  attachments: readonly Attachment[]
  /** Who wrote the prompt: the user, or Ferro sending back what failed. */
  source: PromptSource
  items: Item[]
  steers: Steer[]
  times: Readonly<Record<string, ItemTime>>
  status: TurnStatus
  error: string | null
  startedAt: Millis
  endedAt: Millis | null
  /** What the agent reported for the whole turn, once it ended. */
  totals: TurnTotals
  /** The worktree's setup, which ran just before this, the first turn. */
  setup: SetupNote | null
  after: LineNote[]
}

export interface TurnTotals {
  durationMs: number | null
  costMicros: number | null
  model: string | null
}

const NO_TOTALS: TurnTotals = { durationMs: null, costMicros: null, model: null }

/** Where a fork split off from the thread it copied: after `turn`. */
export interface ForkPoint {
  from: ThreadId
  title: string
  turn: TurnId
}

/** A thread's log folded into turns, as far as `seq`. */
export interface Transcript {
  seq: number
  turns: Turn[]
  context: ContextUsage | null
  /** A setup that ran with no turn after it yet; the next turn takes it. */
  setup: SetupNote | null
  fork: ForkPoint | null
}

export const EMPTY_TRANSCRIPT: Transcript = {
  seq: 0,
  turns: [],
  context: null,
  setup: null,
  fork: null,
}

/** `gap` means events were missed and the log must be fetched again from `seq`. */
export type Applied = { transcript: Transcript } | 'gap' | 'seen'

export function applyEvent(transcript: Transcript, event: ThreadEvent): Applied {
  if (event.seq <= transcript.seq) return 'seen'
  if (event.seq !== transcript.seq + 1) return 'gap'
  const { body } = event
  const next = { ...transcript, seq: event.seq }
  switch (body.type) {
    case 'setupStarted':
    case 'setupSkipped':
    case 'setupRan':
    case 'setupUntrusted':
      return { transcript: { ...next, setup: { ...body, at: event.at } } }
    case 'turnStarted':
      return {
        transcript: {
          ...next,
          setup: null,
          turns: [
            ...transcript.turns,
            {
              id: body.turn,
              prompt: body.prompt,
              attachments: body.attachments ?? [],
              source: body.source,
              items: [],
              steers: [],
              times: {},
              status: 'running',
              error: null,
              startedAt: event.at,
              endedAt: null,
              totals: NO_TOTALS,
              setup: transcript.setup,
              after: [],
            },
          ],
        },
      }
    case 'item':
      return {
        transcript: {
          ...next,
          turns: updateTurn(transcript.turns, body.turn, (turn) => ({
            ...turn,
            items: upsert(turn.items, body.item),
            times: timed(turn.times, body.item, event.at),
          })),
        },
      }
    case 'steered':
      return {
        transcript: {
          ...next,
          turns: updateTurn(transcript.turns, body.turn, (turn) => ({
            ...turn,
            steers: [
              ...turn.steers,
              {
                prompt: body.prompt,
                attachments: body.attachments ?? [],
                at: event.at,
                before: turn.items.length,
              },
            ],
          })),
        },
      }
    case 'context':
      return { transcript: { ...next, context: body.usage } }
    case 'forked': {
      const turn = transcript.turns.at(-1)
      const fork = turn ? { from: body.from, title: body.title, turn: turn.id } : null
      return { transcript: { ...next, fork } }
    }
    case 'turnsRewound': {
      const at = transcript.turns.findIndex((turn) => turn.id === body.from)
      return { transcript: at < 0 ? next : { ...next, turns: transcript.turns.slice(0, at) } }
    }
    case 'turnEnded':
      return {
        transcript: {
          ...next,
          turns: updateTurn(transcript.turns, body.turn, (turn) => ({
            ...turn,
            status: body.status,
            error: body.error,
            endedAt: event.at,
            totals: {
              durationMs: body.durationMs ?? event.at - turn.startedAt,
              costMicros: body.costMicros ?? null,
              model: body.model ?? null,
            },
          })),
        },
      }
    case 'checksRan':
    case 'reviewed':
    case 'shipped':
    case 'ciFinished':
    case 'merged':
    case 'lineStopped': {
      const last = transcript.turns.at(-1)
      if (!last) return { transcript: next }
      return {
        transcript: {
          ...next,
          turns: updateTurn(transcript.turns, last.id, (turn) => ({
            ...turn,
            after: [...turn.after, { ...body, at: event.at }],
          })),
        },
      }
    }
  }
}

/** A turn's items split where the user's messages went in, each part after the message that opened it. */
export function steerParts(
  turn: Pick<Turn, 'items' | 'steers'>,
): { steer: Steer | null; items: Item[] }[] {
  const parts: { steer: Steer | null; items: Item[] }[] = []
  let from = 0
  let steer: Steer | null = null
  for (const next of turn.steers) {
    parts.push({ steer, items: turn.items.slice(from, next.before) })
    from = next.before
    steer = next
  }
  parts.push({ steer, items: turn.items.slice(from) })
  return parts
}

/** Applies events in order, stopping at a gap. */
export function applyEvents(transcript: Transcript, events: readonly ThreadEvent[]): Applied {
  let current = transcript
  for (const event of events) {
    const applied = applyEvent(current, event)
    if (applied === 'gap') return 'gap'
    if (applied !== 'seen') current = applied.transcript
  }
  return { transcript: current }
}

/** Streams text onto the end of a message or reasoning item; others ignore it. */
export function applyDelta(transcript: Transcript, delta: ItemDelta): Transcript {
  return {
    ...transcript,
    turns: updateTurn(transcript.turns, delta.turn, (turn) => ({
      ...turn,
      items: turn.items.map((item) => {
        if (item.id !== delta.item) return item
        const { kind } = item
        if (kind.type !== 'assistantMessage' && kind.type !== 'reasoning') return item
        return { ...item, kind: { ...kind, text: kind.text + delta.text } }
      }),
    })),
  }
}

function updateTurn(turns: Turn[], id: TurnId, update: (turn: Turn) => Turn): Turn[] {
  return turns.map((turn) => (turn.id === id ? update(turn) : turn))
}

function timed(
  times: Readonly<Record<string, ItemTime>>,
  item: Item,
  at: Millis,
): Readonly<Record<string, ItemTime>> {
  const known = times[item.id]
  const end = item.status === 'running' ? null : (known?.end ?? at)
  if (known && known.end === end) return times
  return { ...times, [item.id]: { start: known?.start ?? at, end } }
}

function upsert(items: Item[], item: Item): Item[] {
  const index = items.findIndex((existing) => existing.id === item.id)
  if (index === -1) return [...items, item]
  return items.with(index, item)
}

/**
 * How many things worth reading the transcript holds: replies, finished turns, the line's notes
 * and questions. The scroll button counts how many arrived since the user scrolled away.
 */
export function landmarks(transcript: Transcript): number {
  let count = 0
  for (const turn of transcript.turns) {
    if (turn.status !== 'running') count += 1
    count += turn.after.length
    for (const { kind } of turn.items) {
      if (kind.type === 'request' || (kind.type === 'assistantMessage' && kind.text !== '')) {
        count += 1
      }
    }
  }
  return count
}

/** The conversation as Markdown: each prompt and the replies to it, without the steps between. */
export function conversationText(transcript: Transcript, agent: string): string {
  return transcript.turns
    .map((turn) => {
      const replies = turn.items.flatMap((item) =>
        item.kind.type === 'assistantMessage' && item.kind.text.trim() !== ''
          ? [item.kind.text.trim()]
          : [],
      )
      const prompt = `**${turn.source === 'user' ? 'You' : 'Ferro'}:** ${turn.prompt.trim()}`
      return [prompt, ...replies.map((reply) => `**${agent}:** ${reply}`)].join('\n\n')
    })
    .join('\n\n---\n\n')
}
