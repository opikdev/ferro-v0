import type { Item, ToolKind } from '@ferro/protocol'

/** What a turn shows: runs of tool calls fold into one line; helpers and everything else stand alone. */
export type Block = { type: 'steps'; items: Item[] } | { type: 'item'; item: Item }

const FOLDED = new Set<Item['kind']['type']>(['tool', 'reasoning'])

export function blocks(items: readonly Item[]): Block[] {
  const result: Block[] = []
  for (const item of items) {
    const last = result.at(-1)
    if (!FOLDED.has(item.kind.type) || isHelper(item)) result.push({ type: 'item', item })
    else if (last?.type === 'steps') last.items.push(item)
    else result.push({ type: 'steps', items: [item] })
  }
  return result
}

export function isHelper(item: Item): boolean {
  return item.kind.type === 'tool' && item.kind.kind.type === 'agent'
}

type Tally = Record<ToolKind['type'] | 'thought', number>

const PHRASES: readonly [keyof Tally, (count: number) => string][] = [
  ['thought', () => 'thought'],
  ['read', (count) => `read ${plural(count, 'file')}`],
  ['search', (count) => `searched ${plural(count, 'time')}`],
  ['edit', (count) => `edited ${plural(count, 'file')}`],
  ['command', (count) => `ran ${plural(count, 'command')}`],
  ['web', (count) => `used the web ${plural(count, 'time')}`],
  ['agent', (count) => `started ${plural(count, 'subagent')}`],
  ['mcp', (count) => `used ${plural(count, 'tool')}`],
  ['other', (count) => `used ${plural(count, 'tool')}`],
]

/** One line for a run of steps, such as "Read 14 files, searched 3 times". */
export function summary(items: readonly Item[]): string {
  const tally: Tally = {
    thought: 0,
    read: 0,
    search: 0,
    edit: 0,
    command: 0,
    web: 0,
    agent: 0,
    mcp: 0,
    other: 0,
  }
  const edited = new Set<string>()
  for (const { kind } of items) {
    if (kind.type === 'reasoning') tally.thought += 1
    else if (kind.type !== 'tool') continue
    else if (kind.kind.type === 'edit') edited.add(kind.target)
    else tally[kind.kind.type] += 1
  }
  tally.edit = edited.size
  const text = PHRASES.filter(([key]) => tally[key] > 0)
    .map(([key, phrase]) => phrase(tally[key]))
    .join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const VERBS: Record<Exclude<ToolKind['type'], 'agent'>, string> = {
  command: 'Running',
  read: 'Reading',
  edit: 'Editing',
  search: 'Searching',
  web: 'Browsing',
  mcp: 'Using',
  other: 'Using',
}

/** What a running turn is doing now, from its newest running tool call. */
export function activity(items: readonly Item[]): { verb: string; target: string } {
  const running = items.findLast((item) => item.status === 'running' && item.kind.type === 'tool')
  if (running?.kind.type !== 'tool') return { verb: 'Thinking', target: '' }
  // The helper's own row already says what it was asked.
  if (running.kind.kind.type === 'agent') return { verb: 'Waiting for the helper', target: '' }
  return { verb: VERBS[running.kind.kind.type], target: running.kind.target }
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}
