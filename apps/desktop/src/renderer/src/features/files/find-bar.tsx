import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search'
import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { useState } from 'react'

import { FindBar as FindBarView } from '@/components/find-bar'

/** Past this many matches the count stops, as counting a huge file on each key would lag. */
const MAX_COUNTED = 9_999

/** How many matches the query has, and which one the selection is on (`-1` for none). */
function countMatches(state: EditorState): { count: number; index: number } {
  const query = getSearchQuery(state)
  if (!query.search || !query.valid) return { count: 0, index: -1 }
  const { from, to } = state.selection.main
  const cursor = query.getCursor(state)
  let count = 0
  let index = -1
  for (let match = cursor.next(); !match.done && count < MAX_COUNTED; match = cursor.next()) {
    if (match.value.from === from && match.value.to === to) index = count
    count += 1
  }
  return { count, index }
}

/**
 * Find in the open file, in the same bar as find in thread. Case counts once the query has a
 * capital, as in most editors' smart case.
 */
export function FindBar({ view, state }: { view: EditorView; state: EditorState }) {
  const [text, setText] = useState(() => getSearchQuery(state).search)
  const { count, index } = countMatches(state)

  const type = (next: string) => {
    setText(next)
    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          search: next,
          caseSensitive: next !== next.toLowerCase(),
          literal: true,
        }),
      ),
    })
    if (next === '') return
    // From where the last match began, so a longer query stays on the same spot.
    view.dispatch({
      selection: { anchor: view.state.selection.main.from },
      userEvent: 'select.search',
    })
    findNext(view)
  }
  const close = () => {
    closeSearchPanel(view)
    view.focus()
  }

  return (
    <FindBarView
      mainField
      label="Find in file"
      text={text}
      onText={type}
      count={{
        current: index === -1 ? 0 : index + 1,
        total: count,
        more: count === MAX_COUNTED,
      }}
      onUp={() => findPrevious(view)}
      onDown={() => findNext(view)}
      onClose={close}
    />
  )
}
