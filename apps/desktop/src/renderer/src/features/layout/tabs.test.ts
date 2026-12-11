import { describe, expect, it } from 'vitest'

import {
  activeTab,
  closeTab,
  createStrip,
  insertTab,
  moveTab,
  selectTab,
  setTabContent,
  type Tab,
  type TabStrip,
  tabId,
} from './tabs'

const tab = (id: number): Tab => ({ id: tabId(id), kind: null, ref: null })

function strip(count: number): TabStrip {
  let result = createStrip(tab(0))
  for (let id = 1; id < count; id++) result = insertTab(result, tab(id))
  return result
}

const ids = (tabs: TabStrip) => tabs.tabs.map((each) => each.id)

describe('tab strip', () => {
  it('activates a tab when it opens', () => {
    const tabs = strip(3)

    expect(ids(tabs)).toEqual([0, 1, 2])
    expect(activeTab(tabs).id).toBe(2)
  })

  it('activates the right neighbour when the active tab closes', () => {
    const tabs = closeTab(selectTab(strip(3), tabId(1)), tabId(1))

    expect(tabs && activeTab(tabs).id).toBe(2)
  })

  it('activates the left neighbour when the active tab was last', () => {
    const tabs = closeTab(strip(3), tabId(2))

    expect(tabs && activeTab(tabs).id).toBe(1)
  })

  it('keeps the active tab when another one closes', () => {
    const before = closeTab(strip(3), tabId(0))
    const after = closeTab(selectTab(strip(3), tabId(0)), tabId(2))

    expect(before && [activeTab(before).id, before.tabs.length]).toEqual([2, 2])
    expect(after && activeTab(after).id).toBe(0)
  })

  it('keeps the last tab and ignores unknown ones', () => {
    expect(closeTab(strip(1), tabId(0))).toBeUndefined()
    expect(closeTab(strip(2), tabId(9))).toBeUndefined()
  })

  it('moves a tab into the slot it is dropped on, either way, and activates it', () => {
    const right = moveTab(strip(3), tabId(0), 2)
    const left = moveTab(strip(3), tabId(2), 0)

    expect([ids(right), activeTab(right).id]).toEqual([[1, 2, 0], 0])
    expect([ids(left), activeTab(left).id]).toEqual([[2, 0, 1], 2])
  })

  it('clamps an insert to the end of the strip', () => {
    const tabs = insertTab(strip(2), tab(9), 7)

    expect([ids(tabs), activeTab(tabs).id]).toEqual([[0, 1, 9], 9])
  })

  it('ignores unknown ids when selecting or setting a kind', () => {
    const tabs = strip(2)

    expect(selectTab(tabs, tabId(7))).toBe(tabs)
    expect(setTabContent(tabs, tabId(7), { kind: 'files', ref: 'follow' })).toBe(tabs)
  })

  it('sets the kind of only that tab', () => {
    const tabs = setTabContent(strip(2), tabId(0), { kind: 'shell', ref: 'follow' })

    expect(tabs.tabs.map((each) => each.kind)).toEqual(['shell', null])
  })
})
