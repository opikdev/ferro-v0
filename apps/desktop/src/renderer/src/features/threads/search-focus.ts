import { createContext, useContext } from 'react'

/** The holder of the search match being looked at, so whatever folds it away opens. */
export const SearchFocus = createContext<string | null>(null)

/** Whether the match being looked at is one of `ids`. */
export function useHoldsFocus(ids: readonly string[]): boolean {
  const focus = useContext(SearchFocus)
  return focus !== null && ids.includes(focus)
}
