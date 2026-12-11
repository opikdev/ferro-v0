import type { Item, Tool, ToolKind } from '@ferro/protocol'

import type { ItemTime } from './transcript'

/**
 * What a turn shows: runs of tool calls and thinking fold into one line; helpers, messages and
 * everything else stand alone.
 */
export type Block =
  | { type: 'steps'; id: string; rows: Row[] }
  | { type: 'helper'; id: string; item: Item; steps: Item[] }
  | { type: 'item'; id: string; item: Item }

/** A line inside a run: one step, or reads and searches in a row shown as one. */
export type Row = { type: 'step'; item: Item } | { type: 'explore'; id: string; items: Item[] }

const FOLDED = new Set<Item['kind']['type']>(['tool', 'reasoning'])
const EXPLORING = new Set<ToolKind['type']>(['read', 'search'])
/** Fewer reads or searches in a row than this stay separate lines. */
const MIN_EXPLORE_GROUP = 2

export function blocks(items: readonly Item[]): Block[] {
  const nested = new Map<string, Item[]>()
  const latestPlan = items.findLast((item) => item.kind.type === 'plan')
  const result: Block[] = []
  let run: Item[] = []
  const closeRun = () => {
    const first = run[0]
    if (first) result.push({ type: 'steps', id: first.id, rows: toRows(run) })
    run = []
  }
  for (const item of items) {
    const parent = parentOf(item)
    if (parent !== undefined) {
      nested.set(parent, [...(nested.get(parent) ?? []), item])
      continue
    }
    // The agent rewrites its plan as it goes: only the newest version shows.
    if (item.kind.type === 'plan' && item !== latestPlan) continue
    if (isHelper(item)) {
      closeRun()
      result.push({ type: 'helper', id: item.id, item, steps: [] })
    } else if (isFiling(item)) {
      // A follow-up the agent filed waits for the user, so it doesn't fold away with the rest.
      closeRun()
      result.push({ type: 'steps', id: item.id, rows: [{ type: 'step', item }] })
    } else if (FOLDED.has(item.kind.type)) {
      run.push(item)
    } else {
      closeRun()
      result.push({ type: 'item', id: item.id, item })
    }
  }
  closeRun()
  for (const block of result) {
    if (block.type === 'helper') block.steps = nested.get(block.id) ?? []
  }
  return result
}

/** Where the answer a turn ended on begins: the agent's messages after its last other block. */
export function answerStart(all: readonly Block[]): number {
  let start = all.length
  while (start > 0) {
    const block = all[start - 1]
    if (block?.type !== 'item' || block.item.kind.type !== 'assistantMessage') break
    start -= 1
  }
  return start
}

/** The items a block shows, nested helper steps included, so search can open what holds them. */
export function blockItemIds(block: Block): string[] {
  switch (block.type) {
    case 'steps':
      return rowItems(block.rows).map((item) => item.id)
    case 'helper':
      return [block.id, ...block.steps.map((item) => item.id)]
    case 'item':
      return [block.id]
  }
}

function toRows(items: readonly Item[]): Row[] {
  const result: Row[] = []
  let group: Item[] = []
  const closeGroup = () => {
    const first = group[0]
    if (!first) return
    if (group.length >= MIN_EXPLORE_GROUP)
      result.push({ type: 'explore', id: first.id, items: group })
    else result.push(...group.map((item): Row => ({ type: 'step', item })))
    group = []
  }
  for (const item of items) {
    if (isExploring(item)) {
      group.push(item)
      continue
    }
    closeGroup()
    result.push({ type: 'step', item })
  }
  closeGroup()
  return result
}

/** The steps of a run, flat, as the run's summary and status count them. */
export function rowItems(rows: readonly Row[]): Item[] {
  return rows.flatMap((row) => (row.type === 'step' ? [row.item] : row.items))
}

/** The MCP server Ferro gives agents, whose calls are Board actions rather than tools. */
export const BOARD_SERVER = 'ferro'
const FILE_TOOL = 'board_file'

function isFiling(item: Item): boolean {
  return (
    item.kind.type === 'tool' &&
    item.kind.server === BOARD_SERVER &&
    item.kind.target === FILE_TOOL &&
    item.status === 'done'
  )
}

export function isHelper(item: Item): boolean {
  return item.kind.type === 'tool' && item.kind.kind.type === 'agent'
}

/** A read or search that worked: those in a row read as one line. A failed one stands out. */
function isExploring(item: Item): boolean {
  return item.kind.type === 'tool' && EXPLORING.has(item.kind.kind.type) && item.status !== 'failed'
}

function parentOf(item: Item): string | undefined {
  return item.kind.type === 'tool' ? item.kind.parent : undefined
}

/** From the first step's start to the last one's end, or to `now` while one still runs. */
export function span(
  items: readonly Item[],
  times: Readonly<Record<string, ItemTime>>,
  now: number,
): number | null {
  const known = items.flatMap((item) => times[item.id] ?? [])
  const first = known[0]
  if (!first) return null
  const running = items.some((item) => item.status === 'running')
  const end = running ? now : Math.max(...known.map((time) => time.end ?? time.start))
  return Math.max(0, end - first.start)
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
  // Thinking is worth naming only when it is all the run did.
  const did = PHRASES.filter(([key]) => key !== 'thought' && tally[key] > 0)
  const text = (did.length > 0 ? did : PHRASES.filter(([key]) => tally[key] > 0))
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

/** What a step acted on, as its row names it: paths from the worktree, MCP tools by server. */
export function toolTarget(tool: Tool, root: string): string {
  if (tool.kind.type === 'mcp' && tool.server) return `${tool.server} · ${tool.target}`
  const prefix = root.endsWith('/') ? root : `${root}/`
  return root && tool.target.startsWith(prefix) ? tool.target.slice(prefix.length) : tool.target
}
