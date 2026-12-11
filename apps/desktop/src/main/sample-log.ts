import type {
  EventBody,
  Item,
  ItemStatus,
  PromptSource,
  ThreadEvent,
  Tool,
  ToolKind,
  TurnStatus,
} from '@ferro/protocol'

/* Dev only: writes the logs behind the sample threads (see sample-events.ts). */

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const DAY = 24 * 60 * MINUTE

/** Writes a thread's log in order, each event a little after the one before. */
export class Log {
  readonly events: ThreadEvent[] = []
  private turnId = ''
  private turns = 0

  constructor(
    private readonly thread: string,
    private at: number,
  ) {}

  private push(body: EventBody, after: number): void {
    this.at += after
    this.events.push({ thread: this.thread, seq: this.events.length + 1, at: this.at, body })
  }

  /** A setup command that waits for the user's trust, before the first turn. */
  setupWaits(command: string): this {
    this.push({ type: 'setupUntrusted', command }, SECOND)
    return this
  }

  turn(prompt: string, source: PromptSource = 'user', after = MINUTE): this {
    this.turns += 1
    this.turnId = `${this.thread}-turn-${this.turns}`
    this.push({ type: 'turnStarted', turn: this.turnId, prompt, source }, after)
    return this
  }

  /** An item that ran for `took` ms: logged once as it starts and again as it ends. */
  item(item: Item, took = 2 * SECOND): this {
    if (item.status !== 'running') {
      this.push({ type: 'item', turn: this.turnId, item: { ...item, status: 'running' } }, SECOND)
    }
    this.push({ type: 'item', turn: this.turnId, item }, item.status === 'running' ? SECOND : took)
    return this
  }

  end(
    status: TurnStatus,
    totals: { model?: string; costMicros?: number } = {},
    error: string | null = null,
  ): this {
    const started = this.events.findLast((event) => event.body.type === 'turnStarted')?.at ?? 0
    this.push(
      {
        type: 'turnEnded',
        turn: this.turnId,
        status,
        error,
        durationMs: this.at + SECOND - started,
        ...totals,
      },
      SECOND,
    )
    return this
  }

  note(body: EventBody): this {
    this.push(body, 20 * SECOND)
    return this
  }
}

let ids = 0
export const id = () => {
  ids += 1
  return `item-${ids}`
}

export const tool = (
  kind: ToolKind,
  target: string,
  more: Partial<Tool> = {},
  status: ItemStatus = 'done',
): Item => ({
  id: id(),
  status,
  kind: { type: 'tool', kind, target, ...more },
})
export const say = (text: string, status: ItemStatus = 'done'): Item => ({
  id: id(),
  status,
  kind: { type: 'assistantMessage', text },
})
export const think = (text: string, status: ItemStatus = 'done'): Item => ({
  id: id(),
  status,
  kind: { type: 'reasoning', text },
})
export const read = (root: string, path: string) =>
  tool({ type: 'read' }, `${root}/${path}`, { path: `${root}/${path}` })
export const search = (query: string) =>
  tool({ type: 'search' }, query, {
    output: 'src/session.ts:42\nsrc/auth/refresh.ts:17\nsrc/auth/refresh.ts:88',
  })
export const run = (command: string, output: string, exitCode = 0, durationMs = 3400) =>
  tool(
    { type: 'command' },
    command,
    { output, exitCode, durationMs },
    exitCode === 0 ? 'done' : 'failed',
  )
