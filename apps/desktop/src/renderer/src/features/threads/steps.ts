import type { Item, Tool, ToolKind } from '@ferro/protocol'

import type { ItemTime } from './transcript'

/**
 * What a turn shows: runs of tool calls and thinking, laid out flat; helpers, messages and
 * everything else stand alone.
 */
export type Block =
  | { type: 'steps'; id: string; rows: Row[] }
  | { type: 'helper'; id: string; item: Item; steps: Item[] }
  | { type: 'item'; id: string; item: Item }

/**
 * A line inside a run: one step, or steps of one sort in a row shown as one line that opens to
 * them. Thinking is always a step of its own, never inside a group.
 */
export type Row =
  | { type: 'step'; item: Item }
  | { type: 'group'; id: string; sort: Sort; items: Item[] }

/** What steps in a row share to show as one line: reads and searches together, else their kind. */
export type Sort = 'explore' | 'command' | 'edit' | 'web' | 'tool'

const FOLDED = new Set<Item['kind']['type']>(['tool', 'reasoning'])
const SORTS: Record<Exclude<ToolKind['type'], 'agent'>, Sort> = {
  read: 'explore',
  search: 'explore',
  command: 'command',
  edit: 'edit',
  web: 'web',
  mcp: 'tool',
  other: 'tool',
}
/** Fewer steps of one sort in a row than this stay separate lines. */
const MIN_GROUP = 2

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
    // Thinking the agent keeps to itself has nothing to show; the live "Thinking" line covers it.
    if (item.kind.type === 'reasoning' && !item.kind.text.trim()) continue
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
  let groupSort: Sort | null = null
  const closeGroup = () => {
    const first = group[0]
    if (first && groupSort && group.length >= MIN_GROUP)
      result.push({ type: 'group', id: first.id, sort: groupSort, items: group })
    else result.push(...group.map((item): Row => ({ type: 'step', item })))
    group = []
    groupSort = null
  }
  for (const item of items) {
    const sort = sortOf(item)
    if (sort !== null && sort === groupSort) {
      group.push(item)
      continue
    }
    closeGroup()
    if (sort === null) result.push({ type: 'step', item })
    else {
      group = [item]
      groupSort = sort
    }
  }
  closeGroup()
  return result
}

/** The steps of a run, flat, as the run's summary and status count them. */
export function rowItems(rows: readonly Row[]): Item[] {
  return rows.flatMap((row) => (row.type === 'step' ? [row.item] : row.items))
}

/** Which steps this one groups with, or `null` for one that always stands alone. */
function sortOf(item: Item): Sort | null {
  if (item.kind.type !== 'tool' || item.kind.kind.type === 'agent') return null
  // The Board's own tools each say what they did in their own words.
  if (item.kind.server === BOARD_SERVER) return null
  return SORTS[item.kind.kind.type]
}

/** A step that didn't work: it failed, or its command exited with an error. */
export function isFailed(item: Item): boolean {
  if (item.status === 'failed') return true
  return item.kind.type === 'tool' && item.kind.exitCode !== undefined && item.kind.exitCode !== 0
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

type Tally = Record<ToolKind['type'], number>

const PHRASES: readonly [keyof Tally, (count: number) => string][] = [
  ['read', (count) => `read ${plural(count, 'file')}`],
  ['search', (count) => `searched ${plural(count, 'time')}`],
  ['edit', (count) => `edited ${plural(count, 'file')}`],
  ['command', (count) => `ran ${plural(count, 'command')}`],
  ['web', (count) => `used the web ${plural(count, 'time')}`],
  ['agent', (count) => `started ${plural(count, 'subagent')}`],
  ['mcp', (count) => `used ${plural(count, 'tool')}`],
  ['other', (count) => `used ${plural(count, 'tool')}`],
]

/** One line for steps in a row, such as "Read 14 files, searched 3 times". */
export function summary(items: readonly Item[]): string {
  const tally: Tally = {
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
    if (kind.type !== 'tool') continue
    if (kind.kind.type === 'edit') edited.add(kind.target)
    else tally[kind.kind.type] += 1
  }
  tally.edit = edited.size
  return capitalize(
    PHRASES.filter(([key]) => tally[key] > 0)
      .map(([key, phrase]) => phrase(tally[key]))
      .join(', '),
  )
}

const NOUNS: Record<ToolKind['type'], string> = {
  read: 'read',
  search: 'search',
  edit: 'edit',
  command: 'command',
  web: 'web lookup',
  agent: 'subagent',
  mcp: 'tool call',
  other: 'tool call',
}

/**
 * What went wrong in a turn's work, for the line it folds under: "1 command failed", or "3 steps
 * failed" when they were of different kinds; `null` when nothing did.
 */
export function failures(items: readonly Item[]): string | null {
  const kinds = new Set<ToolKind['type']>()
  let count = 0
  for (const item of items) {
    if (item.kind.type !== 'tool' || !isFailed(item)) continue
    kinds.add(item.kind.kind.type)
    count += 1
  }
  const [only] = kinds
  if (count === 0 || only === undefined) return null
  return `${plural(count, kinds.size === 1 ? NOUNS[only] : 'step')} failed`
}

function capitalize(text: string): string {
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
