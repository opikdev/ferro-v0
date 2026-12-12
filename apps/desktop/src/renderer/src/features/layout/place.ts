import { createContext, useContext } from 'react'

import type { Slot } from './columns'
import { type LayoutStore, SHEET_CARD, shownTab, useLayout } from './store'
import type { TabId } from './tabs'
import type { CardId } from './tree'

/** The column, card and tab a view is drawn in; the thread card has no tab. */
export interface Place {
  slot: Slot
  card: CardId
  tab: TabId | null
}

export const PlaceContext = createContext<Place | null>(null)

/** Where the view is drawn; `null` outside the cards. */
export function usePlace(): Place | null {
  return useContext(PlaceContext)
}

function here(state: LayoutStore, place: Place): boolean {
  const column = state.columns[place.slot]
  if (!column || state.focused !== place.slot) return false
  if (place.card === SHEET_CARD) {
    const view = state.views[place.slot]
    return (
      Boolean(view?.sheet) &&
      state.sheet !== null &&
      shownTab(state, place.slot, SHEET_CARD) === place.tab
    )
  }
  if (column.card !== place.card) return false
  return place.tab === null || shownTab(state, place.slot, place.card) === place.tab
}

/** Whether the user is in `place`: its card has focus and shows that tab. Outside cards, always. */
export function isHere(place: Place | null): boolean {
  return !place || here(useLayout.getState(), place)
}

/** `isHere`, kept in step with the layout. */
export function useIsHere(place: Place | null): boolean {
  return useLayout((state) => !place || here(state, place))
}
