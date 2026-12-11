import { describe, expect, it } from 'vitest'

import { createLayout, openThread, splitCard } from './layout'
import { canSplitCard, isCramped } from './room'
import { cardId } from './tree'

const first = cardId(0)

describe('canSplitCard', () => {
  it('splits a thread card only when both halves keep room to read', () => {
    const layout = openThread(createLayout(), 'a')

    expect(canSplitCard(layout, first, 'row', { width: 860, height: 600 })).toBe(true)
    expect(canSplitCard(layout, first, 'row', { width: 840, height: 600 })).toBe(false)
    expect(canSplitCard(layout, first, 'column', { width: 600, height: 480 })).toBe(false)
    expect(canSplitCard(layout, first, 'column', { width: 600, height: 490 })).toBe(true)
  })

  it('lets a card still choosing what to show split tighter', () => {
    const layout = splitCard(createLayout(), first, 'row')

    expect(canSplitCard(layout, cardId(1), 'row', { width: 1140, height: 600 })).toBe(true)
    expect(canSplitCard(layout, cardId(1), 'row', { width: 1120, height: 600 })).toBe(false)
  })

  it('keeps room for the kind being added', () => {
    const layout = splitCard(createLayout(), first, 'row')
    const picker = cardId(1)

    expect(canSplitCard(layout, picker, 'row', { width: 1280, height: 600 }, 'files')).toBe(false)
    expect(canSplitCard(layout, picker, 'row', { width: 1300, height: 600 }, 'files')).toBe(true)
    expect(canSplitCard(layout, picker, 'row', { width: 1300, height: 600 }, 'shell')).toBe(false)
  })

  it('opens more than six cards when the screen has room', () => {
    let layout = createLayout()
    for (let card = 0; card < 6; card += 1) layout = splitCard(layout, cardId(card), 'column')

    expect(canSplitCard(layout, first, 'row', { width: 2560, height: 1440 })).toBe(true)
    expect(canSplitCard(layout, first, 'row', { width: 840, height: 1440 })).toBe(false)
  })

  it('counts only cards before the workspace is measured', () => {
    expect(canSplitCard(createLayout(), first, 'row', null)).toBe(true)
    expect(canSplitCard(createLayout(), cardId(7), 'row', null)).toBe(false)
  })
})

describe('isCramped', () => {
  const two = splitCard(createLayout(), first, 'row')

  it('is not while every card keeps its least room', () => {
    expect(isCramped(two, { width: 1000, height: 600 })).toBe(false)
  })

  it('is once the window squeezes a card below it', () => {
    expect(isCramped(two, { width: 480, height: 600 })).toBe(true)
    expect(isCramped(splitCard(createLayout(), first, 'column'), { width: 900, height: 300 })).toBe(
      true,
    )
  })

  it('never is with one card, or before the window is measured', () => {
    expect(isCramped(createLayout(), { width: 200, height: 100 })).toBe(false)
    expect(isCramped(two, null)).toBe(false)
  })
})
