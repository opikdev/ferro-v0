import type {
  ContextUsage,
  Item,
  ItemDelta,
  Millis,
  ThreadEvent,
  TurnId,
  TurnStatus,
} from '@ferro/protocol'

export interface Turn {
  id: TurnId
  prompt: string
  items: Item[]
  status: TurnStatus
  error: string | null
  startedAt: Millis
}

/** A thread's log folded into turns, as far as `seq`. */
export interface Transcript {
  seq: number
  turns: Turn[]
  context: ContextUsage | null
}

export const EMPTY_TRANSCRIPT: Transcript = { seq: 0, turns: [], context: null }

/** `gap` means events were missed and the log must be fetched again from `seq`. */
export type Applied = { transcript: Transcript } | 'gap' | 'seen'

export function applyEvent(transcript: Transcript, event: ThreadEvent): Applied {
  if (event.seq <= transcript.seq) return 'seen'
  if (event.seq !== transcript.seq + 1) return 'gap'
  const { body } = event
  const next = { ...transcript, seq: event.seq }
  switch (body.type) {
    case 'turnStarted':
      return {
        transcript: {
          ...next,
          turns: [
            ...transcript.turns,
            {
              id: body.turn,
              prompt: body.prompt,
              items: [],
              status: 'running',
              error: null,
              startedAt: event.at,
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
          })),
        },
      }
    case 'context':
      return { transcript: { ...next, context: body.usage } }
    case 'turnEnded':
      return {
        transcript: {
          ...next,
          turns: updateTurn(transcript.turns, body.turn, (turn) => ({
            ...turn,
            status: body.status,
            error: body.error,
          })),
        },
      }
  }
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

function upsert(items: Item[], item: Item): Item[] {
  const index = items.findIndex((existing) => existing.id === item.id)
  if (index === -1) return [...items, item]
  return items.with(index, item)
}
