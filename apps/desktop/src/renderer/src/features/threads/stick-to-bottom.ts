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
    const onScroll = () => {
      stuck.current = outer.scrollHeight - outer.scrollTop - outer.clientHeight <= BOTTOM_SLACK_PX
    }
    const follow = new ResizeObserver(() => {
      if (stuck.current) outer.scrollTop = outer.scrollHeight
    })
    outer.addEventListener('scroll', onScroll, { passive: true })
    follow.observe(inner)
    outer.scrollTop = outer.scrollHeight
    return () => {
      outer.removeEventListener('scroll', onScroll)
      follow.disconnect()
    }
  }, [])

  return { scroller, content }
}
