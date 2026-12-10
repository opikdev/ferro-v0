import { type RefObject, useEffect, useRef } from 'react'

/** How close to the end still counts as reading the latest. */
const BOTTOM_SLACK_PX = 24

/**
 * Keeps `scroller` at its end while `content` grows, unless the user has scrolled up to read.
 * Returns the refs to attach.
 */
export function useStickToBottom<S extends HTMLElement, C extends HTMLElement>(): {
  scroller: RefObject<S | null>
  content: RefObject<C | null>
} {
  const scroller = useRef<S>(null)
  const content = useRef<C>(null)
  const stuck = useRef(true)

  useEffect(() => {
    const outer = scroller.current
    const inner = content.current
    if (!outer || !inner) return undefined
    // Where Ferro last scrolled to. A scroll event can land after the content grew again, as it
    // does while a card animates its size, so only scrolling above this counts as the user's.
    let pinnedAt = 0
    const pin = () => {
      outer.scrollTop = outer.scrollHeight
      pinnedAt = outer.scrollTop
    }
    const onScroll = () => {
      if (outer.scrollHeight - outer.scrollTop - outer.clientHeight <= BOTTOM_SLACK_PX) {
        stuck.current = true
      } else if (outer.scrollTop < pinnedAt) {
        stuck.current = false
      }
    }
    const follow = new ResizeObserver(() => {
      if (stuck.current) pin()
    })
    outer.addEventListener('scroll', onScroll, { passive: true })
    follow.observe(inner)
    follow.observe(outer)
    pin()
    return () => {
      outer.removeEventListener('scroll', onScroll)
      follow.disconnect()
    }
  }, [])

  return { scroller, content }
}
