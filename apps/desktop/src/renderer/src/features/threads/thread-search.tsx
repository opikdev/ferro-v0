import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { IconAction } from '@/components/icon'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group'
import { useMessageScroller } from '@/components/ui/message-scroller'

import { stopFollowing } from './message-nav'
import { findMatches, indexesOf, type SearchMatch } from './search'
import type { Transcript } from './transcript'

/** Typing settles this long before the thread is searched again. */
const SEARCH_DEBOUNCE_MS = 120
/** The names the matches are painted under, styled with `::highlight()` in index.css. */
const ALL_MATCHES = 'thread-search'
const THIS_MATCH = 'thread-search-current'

export interface ThreadSearch {
  open: boolean
  /** Bumped each time ⌘F asks for the field, so it takes focus even when already open. */
  summoned: number
  query: string
  matches: SearchMatch[]
  index: number
  current: SearchMatch | null
  summon: () => void
  type: (query: string) => void
  step: (by: 1 | -1) => void
  close: () => void
}

/** Finding text in a thread: what was asked, what it found, and which match is shown. */
export function useThreadSearch(transcript: Transcript | undefined, root: string): ThreadSearch {
  const [open, setOpen] = useState(false)
  const [summoned, setSummoned] = useState(0)
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState('')
  const [index, setIndex] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const matches = useMemo(
    () => (open && transcript ? findMatches(transcript, searched, root) : []),
    [open, transcript, searched, root],
  )
  const at = Math.min(index, matches.length - 1)
  return {
    open,
    summoned,
    query,
    matches,
    index: at,
    current: matches[at] ?? null,
    summon: () => {
      setOpen(true)
      setSummoned((count) => count + 1)
    },
    type: (next) => {
      setQuery(next)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        setSearched(next)
        setIndex(0)
      }, SEARCH_DEBOUNCE_MS)
    },
    step: (by) => {
      if (matches.length > 0) setIndex((at + by + matches.length) % matches.length)
    },
    close: () => {
      clearTimeout(timer.current)
      setOpen(false)
      setQuery('')
      setSearched('')
      setIndex(0)
    },
  }
}

/** The find field over the top-right of the conversation; matches are painted in place. */
export function SearchBar({
  search,
  transcript,
  onClose,
}: {
  search: ThreadSearch
  transcript: Transcript | undefined
  /** After Esc, so focus goes back where the user types. */
  onClose: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const { scrollToMessage } = useMessageScroller()
  const { open, summoned, matches, current } = search
  const needle = open ? search.query.trim().toLowerCase() : ''

  useEffect(() => {
    if (summoned === 0) return
    field.current?.focus()
    field.current?.select()
  }, [summoned])

  // Repainted as the transcript grows, so new text that matches lights up too.
  useEffect(() => {
    const content = contentOf(field.current)
    if (!content || !transcript || needle === '' || matches.length === 0) return undefined
    const ranges = rangesOf(content, needle)
    CSS.highlights.set(ALL_MATCHES, new Highlight(...ranges))
    const shown = current && rangeFor(content, ranges, current)
    if (shown) CSS.highlights.set(THIS_MATCH, new Highlight(shown))
    return () => {
      CSS.highlights.delete(ALL_MATCHES)
      CSS.highlights.delete(THIS_MATCH)
    }
  }, [needle, matches, current, transcript])

  // Only moving to another match scrolls, never the transcript growing under it.
  const holder = current?.holder
  const nth = current?.nth
  const anchor = current?.anchor
  useEffect(() => {
    const content = contentOf(field.current)
    if (!content || holder === undefined || nth === undefined || anchor === undefined) return
    // A folded run opens for its match on this render; its text is laid out by the next frame.
    const frame = requestAnimationFrame(() => {
      const viewport = content.closest('[data-slot=message-scroller-viewport]')
      if (viewport) stopFollowing(viewport)
      const shown = rangeFor(content, rangesOf(content, needle), { holder, nth, anchor })
      if (!shown) {
        scrollToMessage(anchor, { behavior: 'instant' })
        return
      }
      // Instant: a smooth scroll gets cut short as rows on the way lay out.
      shown.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [holder, nth, anchor, needle, scrollToMessage])

  if (!open) return null
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      search.close()
      onClose()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      search.step(event.shiftKey ? -1 : 1)
    }
  }
  const counted =
    needle === ''
      ? ''
      : matches.length === 0
        ? 'No matches'
        : `${search.index + 1} of ${matches.length}`
  return (
    <search className="absolute top-2 right-3 z-20 w-60">
      <InputGroup className="h-8 gap-0.5 border-0 bg-raised pr-1 shadow-popover ring-1 ring-border dark:bg-raised">
        <InputGroupInput
          ref={field}
          aria-label="Find in thread"
          placeholder="Find in thread"
          value={search.query}
          onChange={(event) => search.type(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          className="h-auto py-0 pr-0 pl-2.5 text-[12.5px]"
        />
        <InputGroupAddon align="inline-end" className="mr-0! gap-0.5 p-0">
          {search.query !== '' && <ClearButton onClear={() => search.type('')} />}
          <InputGroupText
            aria-live="polite"
            className="shrink-0 px-1 text-[11.5px] leading-normal font-normal tabular-nums"
          >
            {counted}
          </InputGroupText>
          {matches.length > 1 && (
            <>
              <IconAction
                icon={ArrowUp01Icon}
                label="Previous match"
                className="size-6"
                onClick={() => search.step(-1)}
              />
              <IconAction
                icon={ArrowDown01Icon}
                label="Next match"
                className="size-6"
                onClick={() => search.step(1)}
              />
            </>
          )}
          <IconAction
            icon={Cancel01Icon}
            label="Close"
            className="size-6"
            onClick={() => {
              search.close()
              onClose()
            }}
          />
        </InputGroupAddon>
      </InputGroup>
    </search>
  )
}

function contentOf(field: HTMLElement | null): HTMLElement | null {
  return (
    field
      ?.closest('[data-slot=message-scroller]')
      ?.querySelector<HTMLElement>('[data-slot=message-scroller-content]') ?? null
  )
}

/** Every place `needle` shows in the rendered text under `content`, in document order. */
function rangesOf(content: HTMLElement, needle: string): Range[] {
  const ranges: Range[] = []
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const at of indexesOf(node.textContent?.toLowerCase() ?? '', needle)) {
      const range = new Range()
      range.setStart(node, at)
      range.setEnd(node, at + needle.length)
      ranges.push(range)
    }
  }
  return ranges
}

/** The painted range for `match`: its holder's nth one, or its last when rendering shows fewer. */
function rangeFor(content: HTMLElement, ranges: Range[], match: SearchMatch): Range | undefined {
  const holder = content.querySelector(`[data-search="${CSS.escape(match.holder)}"]`)
  if (!holder) return undefined
  const mine = ranges.filter((range) => holder.contains(range.startContainer))
  return mine[match.nth] ?? mine.at(-1)
}
