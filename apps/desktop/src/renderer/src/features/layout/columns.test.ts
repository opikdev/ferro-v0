import { describe, expect, it } from 'vitest'

import {
  addPickerTab,
  bindNewScreen,
  closeAllTools,
  closeColumn,
  closeTab,
  createLayout,
  findKind,
  type Layout,
  layOutTools,
  moveTab,
  moveTabBeside,
  moveThreadCard,
  openNewScreen,
  openThread,
  pickTool,
  pruneTools,
  releaseThreads,
  restoreColumns,
  showTool,
  splitCard,
  THREAD_CARD,
  TOOLS_KEPT_MS,
  toolCards,
  toggleMaximized,
  toolsAt,
} from './columns'
import { tabId } from './tabs'
import { cardId, cardIds, rootUnits } from './tree'

const NOW = 1_000_000

function notGone(thread: string) {
  return thread !== 'gone'
}

function threads(layout: Layout) {
  return layout.columns.map((column) => column.thread)
}

describe('openThread', () => {
  it('replaces the focused column, opens beside, and focuses a thread already shown', () => {
    const one = openThread(createLayout(), 'a', 'focused', NOW)
    const two = openThread(one, 'b', 'beside', NOW)
    const swapped = openThread(two, 'c', 'beside', NOW)
    const back = openThread(swapped, 'a', 'focused', NOW)

    expect(threads(one)).toEqual(['a'])
    expect(threads(two)).toEqual(['a', 'b'])
    expect(two.focused).toBe(1)
    expect(threads(swapped)).toEqual(['c', 'b'])
    expect(swapped.focused).toBe(0)
    expect(threads(back)).toEqual(['a', 'b'])
    expect(openThread(two, 'a', 'beside', NOW).focused).toBe(0)
  })

  it('keeps each thread its own tools while it is off screen', () => {
    const a = showTool(openThread(createLayout(), 'a', 'focused', NOW), 0, 'changes', 'card')
    const b = openThread(a, 'b', 'focused', NOW)
    const again = openThread(b, 'a', 'focused', NOW)

    expect(toolCards(toolsAt(b, 0))).toEqual([])
    expect(findKind(toolsAt(again, 0), 'changes')?.tab.kind).toBe('changes')
  })
})

describe('the new-thread screen', () => {
  it('takes the whole window, and becomes the thread it starts', () => {
    const two = openThread(openThread(createLayout(), 'a'), 'b', 'beside')
    const screen = openNewScreen(two)
    const bound = bindNewScreen(screen, 'c', NOW)

    expect(threads(screen)).toEqual([null])
    expect(threads(bound)).toEqual(['c'])
    expect(threads(restoreColumns(screen, two.columns, two.focused))).toEqual(['a', 'b'])
  })

  it('opens nothing beside it: a thread takes its place', () => {
    expect(threads(openThread(createLayout(), 'a', 'beside'))).toEqual(['a'])
  })
})

describe('showTool', () => {
  it('opens a kind once, as a card or as a tab of the focused tool card', () => {
    const layout = openThread(createLayout(), 'a')
    const card = showTool(layout, 0, 'changes', 'card')
    const tab = showTool(card, 0, 'shell', 'tab')
    const again = showTool(tab, 0, 'changes', 'card')

    expect(toolCards(toolsAt(card, 0))).toEqual([cardId(1)])
    expect(toolsAt(tab, 0).strips[cardId(1)]?.tabs.map((each) => each.kind)).toEqual([
      'changes',
      'shell',
    ])
    expect(toolCards(toolsAt(again, 0))).toEqual([cardId(1)])
    expect(toolsAt(again, 0).strips[cardId(1)]?.active).toBe(0)
  })

  it('opens by itself only until the user arranges the tools', () => {
    const layout = openThread(createLayout(), 'a')
    const auto = showTool(layout, 0, 'preview', 'card', true)
    const arranged = showTool(auto, 0, 'changes', 'card')
    const closed = closeTab(arranged, 0, cardId(1), tabId(1))
    const ignored = showTool(closed, 0, 'preview', 'card', true)

    expect(toolsAt(auto, 0).arranged).toBe(false)
    expect(auto.columns[0].card).toBe(THREAD_CARD)
    expect(toolsAt(arranged, 0).arranged).toBe(true)
    expect(findKind(toolsAt(ignored, 0), 'preview')).toBeUndefined()
  })
})

describe('closing tools', () => {
  it('closes a card with its last tab, and all tools at once', () => {
    const layout = showTool(
      showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card'),
      0,
      'shell',
      'card',
    )
    const one = closeTab(layout, 0, cardId(2), tabId(2))
    const none = closeAllTools(layout, 0)

    expect(toolCards(toolsAt(one, 0))).toEqual([cardId(1)])
    expect(one.columns[0].card).toBe(cardId(1))
    expect(toolCards(toolsAt(none, 0))).toEqual([])
    expect(none.columns[0].card).toBe(THREAD_CARD)
  })

  it("puts a tab beside the thread's whole unit, or under the thread", () => {
    const layout = showTool(
      showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card'),
      0,
      'shell',
      'tab',
    )
    const right = toolsAt(moveTabBeside(layout, 0, tabId(2), THREAD_CARD, 'row'), 0)
    const under = toolsAt(moveTabBeside(layout, 0, tabId(2), THREAD_CARD, 'column'), 0)
    const left = toolsAt(moveTabBeside(layout, 0, tabId(2), THREAD_CARD, 'row', 'before'), 0)

    expect(cardIds(left.tree.root)).toEqual([2, 0, 1])
    expect(cardIds(right.tree.root)).toEqual([0, 2, 1])
    expect(right.strips[cardId(2)]?.tabs).toEqual([{ id: 2, kind: 'shell' }])
    expect(rootUnits(under.tree.root)[0]).toEqual({
      kind: 'split',
      axis: 'column',
      children: [
        { kind: 'card', id: 0 },
        { kind: 'card', id: 2 },
      ],
      sizes: [0.5, 0.5],
    })
  })

  it('fills the tab waiting to pick a tool with the one dropped there', () => {
    const layout = showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card')
    const waiting = splitCard(layout, 0, cardId(1), 'row')
    const moved = moveTab(waiting, 0, tabId(1), cardId(2), 1)

    expect(toolsAt(moved, 0).strips[cardId(2)]).toEqual({
      tabs: [{ id: 1, kind: 'changes' }],
      active: 0,
    })
  })
})

describe('layOutTools', () => {
  it('lays the named kinds beside the thread and keeps the other tabs', () => {
    const layout = showTool(openThread(createLayout(), 'a'), 0, 'files', 'card')
    const laid = layOutTools(layout, 0, ['changes', 'shell'])
    const tools = toolsAt(laid, 0)

    expect(toolCards(tools)).toEqual([cardId(1), cardId(2)])
    expect(tools.strips[cardId(1)]?.tabs.map((tab) => tab.kind)).toEqual(['changes', 'files'])
    expect(tools.strips[cardId(2)]?.tabs.map((tab) => tab.kind)).toEqual(['shell'])
  })
})

describe('letting threads go', () => {
  it('closes the column of an archived thread, or shows the new-thread screen', () => {
    const two = showTool(
      openThread(openThread(createLayout(), 'a'), 'b', 'beside'),
      1,
      'changes',
      'card',
    )
    const one = releaseThreads(two, ['b'])
    const none = releaseThreads(one, ['a'])

    expect(threads(one)).toEqual(['a'])
    expect(one.tools.b).toBeUndefined()
    expect(threads(none)).toEqual([null])
  })

  it('forgets tools of threads gone or unseen for long, never of one on screen', () => {
    let layout = showTool(openThread(createLayout(), 'old', 'focused', 0), 0, 'changes', 'card')
    layout = showTool(openThread(layout, 'gone', 'focused', 0), 0, 'changes', 'card')
    layout = showTool(openThread(layout, 'kept', 'focused', NOW), 0, 'changes', 'card')
    layout = showTool(openThread(layout, 'shown', 'focused', NOW), 0, 'changes', 'card')
    const pruned = pruneTools(layout, (thread) => thread !== 'gone', NOW + TOOLS_KEPT_MS)

    expect(Object.keys(pruned.tools).toSorted()).toEqual(['kept', 'shown'])
    expect(closeColumn(pruned, 0)).toBe(pruned)
  })

  it('takes a thread that is gone off screen, as archiving it would', () => {
    const one = showTool(openThread(createLayout(), 'gone', 'focused', NOW), 0, null, 'card')
    const two = openThread(
      openThread(createLayout(), 'kept', 'focused', NOW),
      'gone',
      'beside',
      NOW,
    )

    const alone = pruneTools(one, notGone, NOW)
    expect(threads(alone)).toEqual([null])
    expect(alone.tools.gone).toBeUndefined()
    expect(threads(pruneTools(two, notGone, NOW))).toEqual(['kept'])
  })
})

describe('picking a tool on a card', () => {
  it('splits the thread card into a card that asks for its tool, the thread staying left-most', () => {
    const layout = openThread(createLayout(), 'a')
    const down = splitCard(layout, 0, THREAD_CARD, 'column')
    const right = splitCard(down, 0, THREAD_CARD, 'row')

    expect(toolsAt(down, 0).strips[cardId(1)]?.tabs.map((tab) => tab.kind)).toEqual([null])
    expect(down.columns[0].card).toBe(cardId(1))
    expect(toolsAt(right, 0).tree.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [
        {
          kind: 'split',
          axis: 'column',
          children: [
            { kind: 'card', id: 0 },
            { kind: 'card', id: 1 },
          ],
          sizes: [0.5, 0.5],
        },
        { kind: 'card', id: 2 },
      ],
      sizes: [0.5, 0.5],
    })
  })

  it('puts the picked tool in the tab, or brings up the one already open', () => {
    const layout = showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card')
    const added = addPickerTab(layout, 0, cardId(1))
    const picked = pickTool(added, 0, tabId(2), 'shell')
    const again = pickTool(addPickerTab(picked, 0, cardId(1)), 0, tabId(3), 'changes')

    expect(toolsAt(picked, 0).strips[cardId(1)]?.tabs.map((tab) => tab.kind)).toEqual([
      'changes',
      'shell',
    ])
    expect(toolsAt(again, 0).strips[cardId(1)]).toEqual({
      tabs: [
        { id: 1, kind: 'changes' },
        { id: 2, kind: 'shell' },
      ],
      active: 0,
    })
  })

  it('keeps one picker tab per card', () => {
    const layout = addPickerTab(
      showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card'),
      0,
      cardId(1),
    )

    expect(addPickerTab(layout, 0, cardId(1)).nextTabId).toBe(layout.nextTabId)
  })
})

describe('moving the thread card', () => {
  it('moves it beside a tool card, keeping its id', () => {
    const layout = showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card')
    const right = moveThreadCard(layout, 0, cardId(1), 'row', 'after')
    const under = moveThreadCard(layout, 0, cardId(1), 'column', 'after')

    expect(cardIds(toolsAt(right, 0).tree.root)).toEqual([1, 0])
    expect(right.columns[0].card).toBe(THREAD_CARD)
    expect(toolsAt(under, 0).tree.root).toEqual({
      kind: 'split',
      axis: 'column',
      children: [
        { kind: 'card', id: 1 },
        { kind: 'card', id: 0 },
      ],
      sizes: [0.5, 0.5],
    })
  })

  it('stays put with nowhere to go', () => {
    const layout = openThread(createLayout(), 'a')

    expect(moveThreadCard(layout, 0, THREAD_CARD, 'row', 'after')).toBe(layout)
  })
})

describe('the new-thread screen', () => {
  it('shows the Board as a view of its own, never as a card', () => {
    const layout = createLayout()
    const board = showTool(layout, 0, 'board', 'card')

    expect(board.newView).toBe('board')
    expect(toolCards(toolsAt(board, 0))).toEqual([])
    expect(showTool(layout, 0, 'changes', 'card')).toBe(layout)
    expect(splitCard(layout, 0, THREAD_CARD, 'row')).toBe(layout)
    expect(toggleMaximized(layout, 0, THREAD_CARD)).toBe(layout)
  })

  it('opens on the composer', () => {
    const board = showTool(openThread(createLayout(), 'a'), 0, 'board', 'card')
    const onNew = showTool(openNewScreen(board), 0, 'board', 'card')

    expect(board.newView).toBe('compose')
    expect(onNew.newView).toBe('board')
    expect(openNewScreen(onNew).newView).toBe('compose')
  })
})
