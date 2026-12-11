import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import type { ISearchOptions, SearchAddon } from '@xterm/addon-search'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { IconAction } from '@/components/icon'

/** Matches are found up to this many; the count says "1000+" past it. */
export const MAX_MATCHES = 1000

/** Decoration colours must be opaque `#rrggbb`: the theme's yellow, dimmed on the card. */
const DECORATIONS: NonNullable<ISearchOptions['decorations']> = {
  matchBackground: '#4a4230',
  matchOverviewRuler: '#ecb45f',
  activeMatchBackground: '#8a7438',
  activeMatchColorOverviewRuler: '#f2c983',
}

/** Case counts once the query has a capital, as in most editors' smart case. */
function searchOptions(query: string, incremental = false): ISearchOptions {
  return { caseSensitive: query !== query.toLowerCase(), incremental, decorations: DECORATIONS }
}

/**
 * Find in a terminal's output, in the same bar as find in a file.
 */
export function TerminalSearch({ search, onClose }: { search: SearchAddon; onClose: () => void }) {
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [results, setResults] = useState({ index: -1, count: 0 })

  useEffect(() => {
    field.current?.focus()
    const listener = search.onDidChangeResults(({ resultIndex, resultCount }) =>
      setResults({ index: resultIndex, count: resultCount }),
    )
    return () => {
      listener.dispose()
      search.clearDecorations()
    }
  }, [search])

  const type = (next: string) => {
    setText(next)
    if (next === '') {
      search.clearDecorations()
      setResults({ index: -1, count: 0 })
      return
    }
    // Incremental keeps the current match while the query grows, instead of jumping on.
    search.findPrevious(next, searchOptions(next, true))
  }
  const earlier = () => search.findPrevious(text, searchOptions(text))
  const later = () => search.findNext(text, searchOptions(text))

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      // The newest output is at the bottom, so the next match is the one above.
      if (event.shiftKey) later()
      else earlier()
    }
  }
  const counted =
    text === ''
      ? ''
      : results.count === 0
        ? 'No matches'
        : `${results.index === -1 ? '–' : results.count - results.index} of ${
            results.count >= MAX_MATCHES ? `${MAX_MATCHES}+` : results.count
          }`

  return (
    <search className="absolute top-2 right-3 z-20 flex h-8 w-64 animate-in items-center gap-0.5 rounded-lg bg-raised pr-1 pl-2.5 font-sans shadow-popover ring-1 ring-border duration-120 fade-in-0 slide-in-from-top-1">
      <input
        ref={field}
        aria-label="Find in the terminal"
        placeholder="Find in the terminal"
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
      {results.count > 1 && (
        <>
          <IconAction
            icon={ArrowUp01Icon}
            label="Earlier match"
            className="size-6"
            onClick={earlier}
          />
          <IconAction
            icon={ArrowDown01Icon}
            label="Later match"
            className="size-6"
            onClick={later}
          />
        </>
      )}
      <IconAction icon={Cancel01Icon} label="Close" className="size-6" onClick={onClose} />
    </search>
  )
}
