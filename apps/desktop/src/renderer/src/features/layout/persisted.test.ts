import type { ThreadId } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { createLayout } from './layout'
import { migrateLayout, restoreLayout, STORAGE_VERSION, storedLayout } from './persisted'
import { cardId } from './tree'

const A: ThreadId = 'a'

const V2 = {
  tree: {
    root: {
      kind: 'split',
      axis: 'row',
      children: [
        { kind: 'card', id: 0 },
        { kind: 'card', id: 1 },
      ],
      sizes: [0.5, 0.5],
    },
    nextId: 2,
  },
  strips: {
    0: { tabs: [{ id: 0, kind: 'thread' }], active: 0 },
    1: {
      tabs: [
        { id: 1, kind: 'thread' },
        { id: 2, kind: 'changes' },
        { id: 3, kind: null },
      ],
      active: 1,
    },
  },
  maximized: 1,
  nextTabId: 4,
}

describe('stored layout', () => {
  it('binds the old global thread to the first Thread tab and lets companions follow', () => {
    const layout = restoreLayout(migrateLayout(V2, 2, A))

    expect(layout.strips[cardId(0)]?.tabs).toEqual([
      { id: 0, kind: 'thread', ref: { thread: 'a' } },
    ])
    expect(layout.strips[cardId(1)]?.tabs).toEqual([
      { id: 1, kind: null, ref: null },
      { id: 2, kind: 'changes', ref: 'follow' },
      { id: 3, kind: null, ref: null },
    ])
    expect(layout.anchor).toBe('a')
    expect(layout.focused).toBe(0)
  })

  it('makes the first Thread tab a draft when no thread was open', () => {
    const layout = restoreLayout(migrateLayout(V2, 2, null))

    expect(layout.strips[cardId(0)]?.tabs[0]).toEqual({ id: 0, kind: 'thread', ref: null })
  })

  it('always opens restored', () => {
    const layout = restoreLayout(migrateLayout(V2, 2, A))

    expect(layout.maximized).toBeNull()
  })

  it('keeps a current layout as stored', () => {
    const layout = { ...createLayout(), anchor: A }

    expect(restoreLayout(migrateLayout(storedLayout(layout), STORAGE_VERSION))).toEqual(layout)
  })

  it('starts fresh from anything malformed', () => {
    const broken = { ...storedLayout(createLayout()), strips: {} }
    const fresh = createLayout()

    expect(restoreLayout('garbage')).toEqual(fresh)
    expect(restoreLayout(null)).toEqual(fresh)
    expect(restoreLayout(broken)).toEqual(fresh)
    expect(restoreLayout({ ...storedLayout(fresh), focused: 9 })).toEqual(fresh)
  })
})
