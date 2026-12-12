import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useRef } from 'react'

import { IconAction } from '@/components/icon'
import { useEscape } from '@/features/commands/escape'
import { cn } from '@/lib/utils'

import { CardFrame, CardTabs, ThreadCard, ToolCard } from './card-view'
import { type Slot, THREAD_CARD, toolsKey } from './columns'
import { ColumnDropTarget } from './drop-target'
import { boxStyle } from './frame-style'
import { Gutter } from './gutter'
import { layoutFrames } from './rects'
import { SHEET_CARD, useLayout } from './store'
import { TabStripView } from './tab-strip-view'

const EASE =
  'transition-[left,top,width,height,opacity] duration-200 ease-out-quint motion-reduce:transition-none'

/**
 * A column's cards, drawn side by side rather than nested, so opening, closing or maximizing
 * moves a card without remounting what it shows.
 */
export function ColumnBody({ slot }: { slot: Slot }) {
  const thread = useLayout((layout) => layout.columns[slot]?.thread ?? null)
  const key = toolsKey(thread)
  const root = useLayout((layout) => layout.views[slot]?.root)
  const hidden = useLayout((layout) => (layout.motion?.key === key ? layout.motion.card : null))
  const maximized = useLayout((layout) =>
    layout.maximized?.slot === slot ? layout.maximized.card : null,
  )
  const resizing = useLayout((layout) => layout.resizing)
  const ref = useRef<HTMLDivElement>(null)

  const frames = layoutFrames(root ?? { kind: 'card', id: THREAD_CARD }, { hidden, maximized })
  // Drawn in the order cards were made, so a card's place in the page never changes.
  const cards = frames.cards.toSorted((a, b) => a.card - b.card)

  return (
    <ColumnDropTarget slot={slot}>
      {/* Clip, not hide: a put-away sheet waits past the right edge and must never scroll in. */}
      <div ref={ref} className="relative min-h-0 flex-1 overflow-clip">
        {cards.map(({ card, rect, shown }) => (
          <div
            key={`${key}:${card}`}
            inert={!shown}
            className={cn('absolute flex', !resizing && EASE, !shown && 'opacity-0')}
            style={boxStyle(rect)}
          >
            {card === THREAD_CARD ? (
              <ThreadCard slot={slot} thread={thread} />
            ) : (
              <ToolCard slot={slot} card={card} />
            )}
          </div>
        ))}
        {frames.gutters.map((gutter) => (
          <Gutter
            key={`${gutter.path.join('.')}:${gutter.divider}`}
            slot={slot}
            frame={gutter}
            workspace={() => ref.current}
          />
        ))}
        <ToolSheet slot={slot} />
      </div>
    </ColumnDropTarget>
  )
}

/**
 * With no room for a tool card beside the thread, the column's tools slide over it from the
 * right; Esc or a click on the thread puts them away. They stay loaded while away.
 */
function ToolSheet({ slot }: { slot: Slot }) {
  const thread = useLayout((layout) => layout.columns[slot]?.thread ?? null)
  const strip = useLayout((layout) => layout.views[slot]?.sheet ?? null)
  const open = useLayout((layout) => strip !== null && layout.sheet === toolsKey(thread))
  const setSheet = useLayout((layout) => layout.setSheet)
  const focused = useLayout((layout) => layout.focused === slot)
  useEscape(() => setSheet(slot, false), open)
  if (!strip) return null

  return (
    <>
      {open && (
        <div
          aria-hidden
          className="absolute inset-0 z-20"
          onPointerDown={() => setSheet(slot, false)}
        />
      )}
      <div
        inert={!open}
        className={cn(
          'absolute inset-y-0 right-0 z-30 flex w-3/5 min-w-70 transition-[translate,visibility] duration-200 ease-out-quint motion-reduce:transition-none',
          open
            ? 'translate-x-0 rounded-xl shadow-xl ring-1 ring-border'
            : 'pointer-events-none invisible translate-x-[calc(100%+8px)]',
        )}
      >
        <CardFrame slot={slot} card={SHEET_CARD} label="Tools">
          <header className="flex h-10 flex-none items-center gap-0.5 px-1.5">
            <TabStripView
              slot={slot}
              card={SHEET_CARD}
              strip={strip}
              folded={new Set()}
              focused={focused}
            />
            <IconAction
              icon={Cancel01Icon}
              label="Put tools away"
              onClick={() => setSheet(slot, false)}
            />
          </header>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <CardTabs slot={slot} card={SHEET_CARD} strip={strip} thread={thread} />
          </div>
        </CardFrame>
      </div>
    </>
  )
}
