import type { WebviewTag } from 'electron'
import { useEffect, useState } from 'react'

import { FindBar } from '@/components/find-bar'

/** Find in the page Preview shows, with Chromium's own highlighting. */
export function PageFind({ page, onClose }: { page: WebviewTag; onClose: () => void }) {
  const [text, setText] = useState('')
  const [count, setCount] = useState<{ current: number; total: number } | null>(null)

  useEffect(() => {
    const onFound = ({ result }: Electron.FoundInPageEvent) =>
      setCount({ current: result.activeMatchOrdinal, total: result.matches })
    page.addEventListener('found-in-page', onFound)
    return () => {
      page.removeEventListener('found-in-page', onFound)
      page.stopFindInPage('clearSelection')
    }
  }, [page])

  const find = (query: string, forward: boolean, findNext: boolean) => {
    if (query === '') return
    // Case counts once the query has a capital, as in most editors' smart case.
    page.findInPage(query, { forward, findNext, matchCase: query !== query.toLowerCase() })
  }
  const type = (next: string) => {
    setText(next)
    if (next === '') {
      page.stopFindInPage('clearSelection')
      setCount(null)
    } else find(next, true, false)
  }

  return (
    <FindBar
      label="Find in the page"
      text={text}
      onText={type}
      count={count}
      onUp={() => find(text, false, true)}
      onDown={() => find(text, true, true)}
      onClose={onClose}
    />
  )
}
