import { createContext, useContext } from 'react'

import { useLayout } from './store'
import { activeTab, type TabId } from './tabs'
import type { CardId } from './tree'

/** The card and tab a view is drawn in. */
export interface Place {
  card: CardId
  tab: TabId
}

export const PlaceContext = createContext<Place | null>(null)

/** Where the view is drawn; `null` outside the cards. */
export function usePlace(): Place | null {
  return useContext(PlaceContext)
}

/** Whether the user is in `place`: its card has focus and shows that tab. Outside cards, always. */
export function isHere(place: Place | null): boolean {
  if (!place) return true
  const { focused, strips } = useLayout.getState()
  const strip = strips[place.card]
  return focused === place.card && strip !== undefined && activeTab(strip).id === place.tab
}

/** `isHere`, kept in step with the layout. */
export function useIsHere(place: Place | null): boolean {
  return useLayout((layout) => {
    if (!place) return true
    const strip = layout.strips[place.card]
    return layout.focused === place.card && strip !== undefined && activeTab(strip).id === place.tab
  })
}
