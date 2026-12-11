import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

import { CardView } from './card-view'
import { boxStyle } from './frame-style'
import { Gutter } from './gutter'
import { layoutFrames } from './rects'
import { soleCard } from './room'
import { useLayout } from './store'

const EASE =
  'transition-[left,top,width,height,opacity] duration-200 ease-out-quint motion-reduce:transition-none'

/**
 * Every open card, drawn side by side rather than nested, so splitting, closing or maximizing
 * moves a card without remounting what it shows. A maximized card fills the space while the others
 * shrink away.
 */
export function Workspace() {
  const root = useLayout((layout) => layout.tree.root)
  const hidden = useLayout((layout) => layout.motion?.card ?? null)
  // A window too small for every card shows the one the user is in, as if maximized.
  const maximized = useLayout((layout) => soleCard(layout, layout.area))
  const resizing = useLayout((layout) => layout.resizing)
  const setArea = useLayout((layout) => layout.setArea)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setArea({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [setArea])

  const frames = layoutFrames(root, { hidden, maximized })
  // Drawn in the order cards were made, so a card's place in the page never changes.
  const cards = frames.cards.toSorted((a, b) => a.card - b.card)

  return (
    <main ref={ref} className="relative min-h-0 min-w-0 flex-1">
      {cards.map(({ card, rect, shown }) => (
        <div
          key={card}
          inert={!shown}
          className={cn('absolute flex', !resizing && EASE, !shown && 'opacity-0')}
          style={boxStyle(rect)}
        >
          <CardView card={card} />
        </div>
      ))}
      {frames.gutters.map((gutter) => (
        <Gutter
          key={`${gutter.path.join('.')}:${gutter.divider}`}
          frame={gutter}
          workspace={() => ref.current}
        />
      ))}
    </main>
  )
}
