import { describe, expect, it } from 'vitest'

import {
  createLayout,
  openThread,
  moveThreadCard,
  showTool,
  splitCard,
  THREAD_CARD,
  toolCards,
  toolsAt,
} from './columns'
import { migrateLayout, restoreLayout, STORAGE_VERSION, storedLayout } from './persisted'
import { cardId } from './tree'

const NOW = 5

const V3 = {
  tree: {
    root: {
      kind: 'split',
      axis: 'row',
      children: [
        { kind: 'card', id: 0 },
        { kind: 'card', id: 1 },
        { kind: 'card', id: 2 },
      ],
      sizes: [0.4, 0.3, 0.3],
    },
    nextId: 3,
  },
  strips: {
    0: { tabs: [{ id: 0, kind: 'thread', ref: { thread: 'a' } }], active: 0 },
    1: {
      tabs: [
        { id: 1, kind: 'changes', ref: 'follow' },
        { id: 2, kind: 'shell', ref: 'follow' },
        { id: 3, kind: 'files', ref: { thread: 'z' } },
      ],
      active: 1,
    },
    2: {
      tabs: [
        { id: 4, kind: 'thread', ref: { thread: 'b' } },
        { id: 5, kind: 'changes', ref: 'follow' },
      ],
      active: 0,
    },
  },
  anchor: 'a',
  maximized: 1,
  nextTabId: 6,
}

describe('stored layout', () => {
  it('turns the old free layout into the thread column with its tools, and one beside', () => {
    const layout = restoreLayout(migrateLayout(V3, 3, NOW))
    const tools = toolsAt(layout, 0)

    expect(layout.columns.map((column) => column.thread)).toEqual(['a', 'b'])
    expect(toolCards(tools)).toEqual([cardId(1)])
    expect(tools.strips[cardId(1)]).toEqual({
      tabs: [
        { id: 1, kind: 'changes' },
        { id: 2, kind: 'shell' },
      ],
      active: 1,
    })
    expect(tools.arranged).toBe(true)
    expect(layout.maximized).toBeNull()
  })

  it('starts fresh from a layout older than the free one', () => {
    expect(restoreLayout(migrateLayout(V3, 2, NOW))).toEqual(createLayout())
  })

  it('keeps a current layout as stored', () => {
    const layout = showTool(openThread(createLayout(), 'a', 'focused', NOW), 0, 'changes', 'card')

    expect(restoreLayout(migrateLayout(storedLayout(layout), STORAGE_VERSION))).toEqual(layout)
  })

  it('keeps a card stacked under the thread', () => {
    const opened = showTool(openThread(createLayout(), 'a', 'focused', NOW), 0, 'changes', 'card')
    const layout = splitCard(opened, 0, THREAD_CARD, 'column')

    expect(restoreLayout(migrateLayout(storedLayout(layout), STORAGE_VERSION))).toEqual(layout)
  })

  it('keeps the thread card wherever it was moved', () => {
    const opened = showTool(openThread(createLayout(), 'a', 'focused', NOW), 0, 'changes', 'card')
    const layout = moveThreadCard(opened, 0, cardId(1), 'row', 'after')

    expect(restoreLayout(migrateLayout(storedLayout(layout), STORAGE_VERSION))).toEqual(layout)
  })

  it('keeps a Tasks tab saved under its old name', () => {
    const layout = showTool(openThread(createLayout(), 'a', 'focused', NOW), 0, 'tasks', 'card')
    const old = JSON.parse(JSON.stringify(storedLayout(layout)).replaceAll('"tasks"', '"board"'))

    expect(restoreLayout(migrateLayout(old, 4))).toEqual(layout)
  })

  it('lets go of tools the new-thread screen once had', () => {
    const layout = showTool(createLayout(), 0, 'tasks', 'card')
    const stored = storedLayout(layout)
    const old = {
      ...stored,
      tools: { '': toolsAt(showTool(openThread(layout, 'a'), 0, 'tasks', 'card'), 0) },
    }

    expect(restoreLayout(old).tools).toEqual({})
  })

  it('never keeps the new-thread screen beside a thread', () => {
    const stored = storedLayout(openThread(createLayout(), 'a', 'focused', NOW))
    const shared = {
      ...stored,
      columns: [{ thread: null, card: 0 }, ...stored.columns],
      focused: 1,
    }

    expect(restoreLayout(shared).columns).toEqual([{ thread: 'a', card: 0 }])
    expect(restoreLayout(shared).focused).toBe(0)
  })

  it('starts fresh from anything malformed', () => {
    const fresh = createLayout()
    const stored = storedLayout(fresh)

    expect(restoreLayout('garbage')).toEqual(fresh)
    expect(restoreLayout(null)).toEqual(fresh)
    expect(restoreLayout({ ...stored, columns: [] })).toEqual(fresh)
    expect(restoreLayout({ ...stored, focused: 9 })).toEqual(fresh)
  })

  it("drops a thread's tools that lost their thread card", () => {
    const layout = showTool(openThread(createLayout(), 'a', 'focused', NOW), 0, 'changes', 'card')
    const stored = storedLayout(layout)
    const tools = stored.tools.a
    const broken = tools && { ...tools, tree: { root: { kind: 'card', id: 1 }, nextId: 2 } }

    expect(restoreLayout({ ...stored, tools: { a: broken } }).tools.a).toBeUndefined()
  })
})
