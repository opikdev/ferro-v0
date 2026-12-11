import { allTabs, findDraft, findThread, type Layout } from './layout'
import {
  type CardKind,
  createStrip,
  DRAFT,
  insertTab,
  type Tab,
  type TabContent,
  type TabStrip,
  tabId,
  threadContent,
} from './tabs'
import { type CardId, cardId, type LayoutNode } from './tree'

export type Preset = 'review' | 'ship' | 'dev'
export const PRESET_IDS: readonly Preset[] = ['review', 'ship', 'dev']

export const PRESETS: Readonly<Record<Preset, { label: string; kinds: readonly CardKind[] }>> = {
  review: { label: 'Lay out cards to review', kinds: ['changes'] },
  ship: { label: 'Lay out cards to ship', kinds: ['changes', 'shell'] },
  dev: { label: 'Lay out cards to develop', kinds: ['preview', 'shell'] },
}

/**
 * Lays the cards out for a job: the thread the user is in on the left, the preset's kinds beside
 * it, the second under the first. No tab is lost: one of a kind the preset wants moves to its
 * card, and every other tab joins the thread's card.
 */
export function applyPreset(layout: Layout, preset: Preset): Layout {
  let next = layout.nextTabId
  const fresh = (content: TabContent): Tab => ({ id: tabId(next++), ...content })
  let rest = allTabs(layout).map(({ tab }) => tab)

  const companions = PRESETS[preset].kinds.map((kind) => {
    const kept = rest.find((tab) => tab.kind === kind && tab.ref === 'follow')
    rest = rest.filter((tab) => tab !== kept)
    return kept ?? fresh({ kind, ref: 'follow' })
  })

  const home = layout.anchor === null ? findDraft(layout) : findThread(layout, layout.anchor)
  const lead = home?.tab ?? fresh(layout.anchor === null ? DRAFT : threadContent(layout.anchor))
  const others = rest.filter((tab) => tab.id !== lead.id)
  let strip: TabStrip = createStrip(lead)
  for (const tab of others) strip = insertTab(strip, tab)
  strip = { ...strip, active: 0 }

  const cards = [strip, ...companions.map((tab) => createStrip(tab))]
  const ids = cards.map((_, index) => cardId(index))
  const leaf = (index: number): LayoutNode => ({ kind: 'card', id: ids[index] ?? cardId(0) })
  const side: LayoutNode =
    companions.length === 1
      ? leaf(1)
      : { kind: 'split', axis: 'column', children: [leaf(1), leaf(2)], sizes: [0.5, 0.5] }
  const root: LayoutNode = {
    kind: 'split',
    axis: 'row',
    children: [leaf(0), side],
    sizes: [0.5, 0.5],
  }

  const strips: Partial<Record<CardId, TabStrip>> = {}
  cards.forEach((each, index) => {
    const id = ids[index]
    if (id !== undefined) strips[id] = each
  })
  return {
    ...layout,
    tree: { root, nextId: cards.length },
    strips,
    focused: cardId(0),
    maximized: null,
    nextTabId: next,
  }
}
