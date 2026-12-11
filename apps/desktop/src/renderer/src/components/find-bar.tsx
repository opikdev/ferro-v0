import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useRef } from 'react'

import { ClearButton } from '@/components/clear-button'
import { IconAction } from '@/components/icon'

/**
 * The find bar over a card's top right: the query, "2 of 9", the steps between matches and
 * close. Enter steps the way `enter` says, usually down, and ⇧Enter the other way; Esc closes.
 */
export function FindBar({
  label,
  text,
  onText,
  count,
  onUp,
  onDown,
  enter = 'down',
  onClose,
}: {
  label: string
  text: string
  onText: (text: string) => void
  /** Where the current match is, from 1, and how many there are; `null` before any search. */
  count: { current: number; total: number; more?: boolean } | null
  /** To the match above; `onDown` to the one below. */
  onUp: () => void
  onDown: () => void
  /** A terminal's newest output is at the bottom, so its Enter goes up. */
  enter?: 'up' | 'down'
  onClose: () => void
}) {
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const up = enter === 'up' ? !event.shiftKey : event.shiftKey
      if (up) onUp()
      else onDown()
    }
  }
  const counted =
    text === '' || count === null
      ? ''
      : count.total === 0
        ? 'No matches'
        : `${count.current === 0 ? '–' : count.current} of ${count.total}${count.more ? '+' : ''}`

  return (
    <search className="absolute top-2 right-3 z-20 flex h-8 w-64 animate-in items-center gap-0.5 rounded-lg bg-raised pr-1 pl-2.5 font-sans shadow-popover ring-1 ring-border duration-120 fade-in-0 slide-in-from-top-1">
      <input
        ref={field}
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => onText(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
      />
      {text !== '' && <ClearButton onClear={() => onText('')} />}
      <span
        aria-live="polite"
        className="shrink-0 px-1 text-[11.5px] text-muted-foreground tabular-nums"
      >
        {counted}
      </span>
      {count !== null && count.total > 1 && (
        <>
          <IconAction
            icon={ArrowUp01Icon}
            label="Previous match"
            className="size-6"
            onClick={onUp}
          />
          <IconAction
            icon={ArrowDown01Icon}
            label="Next match"
            className="size-6"
            onClick={onDown}
          />
        </>
      )}
      <IconAction icon={Cancel01Icon} label="Close" className="size-6" onClick={onClose} />
    </search>
  )
}
