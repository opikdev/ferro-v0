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
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { IconAction } from '@/components/icon'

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
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => getSearchQuery(state).search)
  const { count, index } = countMatches(state)

  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])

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
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) findPrevious(view)
      else findNext(view)
    }
  }
  const counted =
    text === ''
      ? ''
      : count === 0
        ? 'No matches'
        : `${index === -1 ? '–' : index + 1} of ${count === MAX_COUNTED ? `${MAX_COUNTED}+` : count}`

  return (
    <search className="absolute top-2 right-3 z-20 flex h-8 w-64 items-center gap-0.5 rounded-lg bg-raised pr-1 pl-2.5 font-sans shadow-popover ring-1 ring-border">
      <input
        ref={field}
        // CodeMirror focuses its panel's main field when ⌘F asks again.
        main-field="true"
        aria-label="Find in file"
        placeholder="Find in file"
        value={text}
        onChange={(event) => type(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
      />
      {text !== '' && <ClearButton onClear={() => type('')} />}
      <span
        aria-live="polite"
        className="shrink-0 px-1 text-[11.5px] text-muted-foreground tabular-nums"
      >
        {counted}
      </span>
      {count > 1 && (
        <>
          <IconAction
            icon={ArrowUp01Icon}
            label="Previous match"
            className="size-6"
            onClick={() => findPrevious(view)}
          />
          <IconAction
            icon={ArrowDown01Icon}
            label="Next match"
            className="size-6"
            onClick={() => findNext(view)}
          />
        </>
      )}
      <IconAction icon={Cancel01Icon} label="Close" className="size-6" onClick={close} />
    </search>
  )
}
