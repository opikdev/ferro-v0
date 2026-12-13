import type { Item, ToolKind } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { activity, answerStart, blocks, failures, span, summary } from './steps'

let ids = 0
function tool(kind: ToolKind, target: string, status: Item['status'] = 'done'): Item {
  ids += 1
  return { id: `t${ids}`, status, kind: { type: 'tool', kind, target } }
}

const say = (text: string): Item => ({
  id: text,
  status: 'done',
  kind: { type: 'assistantMessage', text },
})
const read = (path: string) => tool({ type: 'read' }, path)
const command = (line: string, status: Item['status'] = 'done') =>
  tool({ type: 'command' }, line, status)
const edit = (path: string) => tool({ type: 'edit', added: 1, removed: 0 }, path)

/** A call to one of the task tools, which Ferro serves as `ferro`. */
const taskTool = (name: string, status: Item['status'] = 'done'): Item => ({
  ...tool({ type: 'mcp' }, name, status),
  kind: { type: 'tool', kind: { type: 'mcp' }, target: name, server: 'ferro' },
})

const thought: Item = { id: 'r1', status: 'done', kind: { type: 'reasoning', text: 'Hmm' } }
const plan = (id: string, text: string): Item => ({
  id,
  status: 'done',
  kind: { type: 'plan', steps: [{ text, status: 'active' }] },
})

describe('blocks', () => {
  it('folds each run of tool calls and keeps messages apart', () => {
    const items = [read('a.ts'), read('b.ts'), say('Found it'), edit('a.ts')]

    expect(blocks(items).map((block) => block.type)).toEqual(['steps', 'item', 'steps'])
  })

  it('keeps a follow-up the agent filed out of the fold, and other task calls in it', () => {
    const filed = taskTool('file_task')
    const items = [taskTool('get_task'), read('a.ts'), filed, taskTool('file_task', 'failed')]

    expect(blocks(items).map((block) => [block.type, block.id])).toEqual([
      ['steps', items[0]?.id],
      ['steps', filed.id],
      ['steps', items[3]?.id],
    ])
  })

  it('keeps a helper apart from the steps around it', () => {
    const items = [read('a.ts'), tool({ type: 'agent', steps: 4 }, 'Find the parser'), read('b.ts')]

    expect(blocks(items).map((block) => block.type)).toEqual(['steps', 'helper', 'steps'])
  })

  it('shows reads and searches in a row as one line, and a lone read as itself', () => {
    const [run] = blocks([
      read('a.ts'),
      tool({ type: 'search' }, 'session'),
      edit('a.ts'),
      read('b.ts'),
    ])

    expect(run?.type === 'steps' && run.rows.map((row) => row.type)).toEqual([
      'group',
      'step',
      'step',
    ])
  })

  it('groups steps of one kind, failed ones too, and never a lone one', () => {
    const [run] = blocks([
      command('pnpm test'),
      command('pnpm lint', 'failed'),
      edit('a.ts'),
      edit('b.ts'),
      command('git status'),
    ])

    expect(
      run?.type === 'steps' && run.rows.map((row) => (row.type === 'group' ? row.sort : 'step')),
    ).toEqual(['command', 'edit', 'step'])
  })

  it('keeps thinking out of groups: it stands between them as its own line', () => {
    const [run] = blocks([command('ls'), thought, command('pnpm test'), command('pnpm lint')])
    const rows = run?.type === 'steps' ? run.rows : []

    expect(rows.map((row) => row.type)).toEqual(['step', 'step', 'group'])
    expect(rows[1]?.type === 'step' && rows[1].item).toBe(thought)
  })

  it('drops thinking the agent kept to itself, so steps around it still group', () => {
    const empty: Item = { id: 'r2', status: 'done', kind: { type: 'reasoning', text: '  ' } }
    const result = blocks([command('ls'), empty, command('pwd')])
    const [run] = result

    expect(result).toHaveLength(1)
    expect(run?.type === 'steps' && run.rows.map((row) => row.type)).toEqual(['group'])
    expect(blocks([empty])).toEqual([])
  })

  it('nests a helper’s own steps under it, wherever they arrive', () => {
    const helper = tool({ type: 'agent', steps: 2 }, 'Find the parser', 'running')
    const own: Item = {
      id: 'h1',
      status: 'done',
      kind: { type: 'tool', kind: { type: 'command' }, target: 'ls', parent: helper.id },
    }
    const result = blocks([helper, read('a.ts'), own])

    expect(result.map((block) => block.type)).toEqual(['helper', 'steps'])
    expect(result[0]?.type === 'helper' && result[0].steps).toEqual([own])
  })

  it('shows only the newest version of the plan', () => {
    const result = blocks([plan('p1', 'Draft'), thought, plan('p2', 'Final')])

    expect(result.map((block) => block.type === 'item' && block.item.id)).toEqual([false, 'p2'])
  })
})

describe('answerStart', () => {
  it('starts at the messages after the last step, however many there are', () => {
    const turn = blocks([read('a.ts'), say('Found it'), edit('a.ts'), say('Done.'), say('Also…')])

    expect(answerStart(turn)).toBe(3)
  })

  it('leaves no answer when the turn ended on a step', () => {
    const turn = blocks([say('Looking'), read('a.ts')])

    expect(answerStart(turn)).toBe(2)
  })

  it('is all answer when the turn only spoke', () => {
    expect(answerStart(blocks([say('Hi')]))).toBe(0)
  })
})

describe('span', () => {
  it('runs from the first step’s start to the last one’s end, or to now while running', () => {
    const done = read('a.ts')
    const running = tool({ type: 'command' }, 'pnpm test', 'running')
    const times = { [done.id]: { start: 100, end: 400 }, [running.id]: { start: 300, end: null } }

    expect(span([done], times, 9000)).toBe(300)
    expect(span([done, running], times, 1100)).toBe(1000)
    expect(span([read('b.ts')], times, 1100)).toBeNull()
  })
})

describe('summary', () => {
  it('counts files once however often they were edited', () => {
    const items = [
      read('a.ts'),
      read('b.ts'),
      tool({ type: 'search' }, 'session'),
      edit('a.ts'),
      edit('a.ts'),
      tool({ type: 'command' }, 'pnpm test'),
    ]

    expect(summary(items)).toBe('Read 2 files, searched 1 time, edited 1 file, ran 1 command')
  })

  it('leaves thinking out of the count', () => {
    expect(summary([thought, read('a.ts')])).toBe('Read 1 file')
  })
})

describe('failures', () => {
  it('names what failed by its kind, or as steps when the kinds differ', () => {
    const exited: Item = {
      id: 'x',
      status: 'done',
      kind: { type: 'tool', kind: { type: 'command' }, target: 'pnpm test', exitCode: 1 },
    }

    expect(failures([read('a.ts'), exited])).toBe('1 command failed')
    expect(failures([exited, command('ls', 'failed')])).toBe('2 commands failed')
    expect(failures([exited, tool({ type: 'read' }, 'b.ts', 'failed')])).toBe('2 steps failed')
    expect(failures([read('a.ts'), thought])).toBeNull()
  })
})

describe('activity', () => {
  it('names the newest running tool call, or thinking when there is none', () => {
    const running = [read('a.ts'), tool({ type: 'command' }, 'pnpm test', 'running')]

    expect(activity(running)).toEqual({ verb: 'Running', target: 'pnpm test' })
    expect(activity([read('a.ts')])).toEqual({ verb: 'Thinking', target: '' })
  })

  it('waits on a running helper without repeating its task', () => {
    const items = [tool({ type: 'agent', steps: 2 }, 'Find the parser', 'running')]

    expect(activity(items)).toEqual({ verb: 'Waiting for the helper', target: '' })
  })
})
