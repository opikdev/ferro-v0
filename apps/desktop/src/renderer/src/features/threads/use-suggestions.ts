import { type KeyboardEvent, type RefObject, type SyntheticEvent, useState } from 'react'

import { activeToken, complete, type Token } from './mentions'
import { optionId, type Suggestion, SUGGESTIONS_ID } from './suggestions'

/** What the menu lists for a token. */
export interface Offer {
  /** Names the list for assistive tech, such as "Files". */
  label: string
  items: readonly Suggestion[]
  /** Said when the list is empty, so the menu doesn't vanish mid-word or while loading. */
  empty: string
}

/** What a composer offers for a token; `null` when the trigger means nothing here. */
export type Suggest = (token: Token) => Offer | null

/** The `@` and `/` menu: which token it's for, its rows, and the keys that drive it. */
export function useSuggestions({
  text,
  setText,
  input,
  suggest,
}: {
  text: string
  setText: (text: string) => void
  input: RefObject<HTMLTextAreaElement | null>
  suggest: Suggest | undefined
}) {
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  // Esc closes the menu for the token it was open on; a new token opens it again.
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [moved, setMoved] = useState({ key: '', index: 0 })

  const token = focused && suggest ? activeToken(text, caret) : null
  const offer = (token && token.start !== dismissed ? suggest?.(token) : null) ?? null
  const open = token !== null && offer !== null
  const rows = offer?.items ?? []
  const key = token ? `${token.trigger}${token.start}:${token.query}` : ''
  const highlight = moved.key === key ? Math.min(moved.index, Math.max(rows.length - 1, 0)) : 0

  const pick = (item: Suggestion) => {
    if (!token) return
    if (item.run) {
      setText(text.slice(0, token.start) + text.slice(caret))
      item.run()
      return
    }
    const next = complete(text, token, caret, item.insert ?? item.label)
    setText(next.text)
    setCaret(next.caret)
    requestAnimationFrame(() => input.current?.setSelectionRange(next.caret, next.caret))
  }

  /** Handles a key meant for the menu; `true` when it was. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || !token || event.nativeEvent.isComposing) return false
    const count = rows.length
    const down = event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')
    const up = event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')
    if ((down || up) && count > 0) {
      setMoved({ key, index: (highlight + (down ? 1 : count - 1)) % count })
      return true
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && count > 0) {
      const item = rows[highlight]
      if (item) pick(item)
      return true
    }
    if (event.key === 'Escape') {
      setDismissed(token.start)
      return true
    }
    return false
  }

  return {
    offer: open ? offer : null,
    highlight,
    pick,
    onKeyDown,
    setHighlight: (index: number) => setMoved({ key, index }),
    /** Call as the text changes, which doesn't always report a selection change. */
    track: (box: HTMLTextAreaElement) => setCaret(box.selectionStart),
    /** Spread on the textarea: tracks the caret and names the menu for assistive tech. */
    inputProps: {
      onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) =>
        setCaret(event.currentTarget.selectionStart),
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      role: 'combobox' as const,
      'aria-expanded': open,
      'aria-controls': open ? SUGGESTIONS_ID : undefined,
      'aria-autocomplete': 'list' as const,
      'aria-activedescendant': open && rows.length > 0 ? optionId(highlight) : undefined,
    },
  }
}
