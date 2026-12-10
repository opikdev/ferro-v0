import type { Item, ToolKind } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { activity, blocks, summary } from './steps'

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
const edit = (path: string) => tool({ type: 'edit', added: 1, removed: 0 }, path)

describe('blocks', () => {
  it('folds each run of tool calls and keeps messages apart', () => {
    const items = [read('a.ts'), read('b.ts'), say('Found it'), edit('a.ts')]

    expect(blocks(items).map((block) => block.type)).toEqual(['steps', 'item', 'steps'])
  })

  it('keeps a helper apart from the steps around it', () => {
    const items = [read('a.ts'), tool({ type: 'agent', steps: 4 }, 'Find the parser'), read('b.ts')]

    expect(blocks(items).map((block) => block.type)).toEqual(['steps', 'item', 'steps'])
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
