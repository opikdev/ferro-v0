import type { ISearchOptions, SearchAddon } from '@xterm/addon-search'
import { useEffect, useState } from 'react'

import { FindBar } from '@/components/find-bar'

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

/** Find in a terminal's output, in the same bar as find in a file. */
export function TerminalSearch({ search, onClose }: { search: SearchAddon; onClose: () => void }) {
  const [text, setText] = useState('')
  const [results, setResults] = useState({ index: -1, count: 0 })

  useEffect(() => {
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

  return (
    <FindBar
      label="Find in the terminal"
      text={text}
      onText={type}
      // Counted from the newest output, at the bottom, which is where a search starts.
      count={{
        current: results.index === -1 ? 0 : results.count - results.index,
        total: Math.min(results.count, MAX_MATCHES),
        more: results.count >= MAX_MATCHES,
      }}
      onUp={() => search.findPrevious(text, searchOptions(text))}
      onDown={() => search.findNext(text, searchOptions(text))}
      enter="up"
      onClose={onClose}
    />
  )
}
