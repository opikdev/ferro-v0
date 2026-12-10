import { useLayoutEffect, useRef } from 'react'

/** The element a list scrolls in: a ScrollArea's viewport. */
export const SCROLLER = '[data-slot=scroll-area-viewport]'

/** How long a row takes to glide to its new place when the order changes. */
const MOVE_MS = 150

interface Place {
  scroller: Element | null
  top: number
}

/**
 * Rows that change place glide there instead of jumping, so the eye can follow a thread from
 * Working to Needs you. Measured after every render, inside each row's scroller, so scrolling
 * never reads as a move.
 */
export function useRowMotion() {
  const container = useRef<HTMLDivElement>(null)
  const places = useRef(new Map<string, Place>())

  useLayoutEffect(() => {
    const root = container.current
    if (root === null) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string, Place>()
    for (const row of root.querySelectorAll<HTMLElement>('[data-row]')) {
      const id = row.dataset.row
      if (id === undefined) continue
      const place = placeOf(row)
      next.set(id, place)
      const before = places.current.get(id)
      if (still || before === undefined || before.scroller !== place.scroller) continue
      const shift = before.top - place.top
      if (shift === 0) continue
      row.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], {
        duration: MOVE_MS,
        easing: 'ease-out',
      })
    }
    places.current = next
  })

  return container
}

function placeOf(row: HTMLElement): Place {
  const scroller = row.closest(SCROLLER)
  const top = row.getBoundingClientRect().top
  if (scroller === null) return { scroller, top }
  return { scroller, top: top - scroller.getBoundingClientRect().top + scroller.scrollTop }
}
