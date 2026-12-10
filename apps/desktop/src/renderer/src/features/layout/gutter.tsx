import type { KeyboardEvent, PointerEvent } from 'react'

import { cn } from '@/lib/utils'

import { useLayout } from './store'
import type { Axis } from './tree'

/** The smallest a card may be dragged to. */
const MIN_CARD_PX = 220
const KEYBOARD_STEP = 0.02

interface GutterProps {
  axis: Axis
  path: readonly number[]
  divider: number
  sizes: readonly number[]
  shown: boolean
  container: () => HTMLElement | null
}

/** The divider between two cards: drag or use the arrow keys to resize, double-click to even them. */
export function Gutter({ axis, path, divider, sizes, shown, container }: GutterProps) {
  const resize = useLayout((layout) => layout.resize)
  const even = useLayout((layout) => layout.even)
  const resizing = useLayout((layout) => layout.resizing)
  const setResizing = useLayout((layout) => layout.setResizing)
  const row = axis === 'row'
  const boundary = sizes.slice(0, divider + 1).reduce((sum, size) => sum + size, 0)

  const moveTo = (share: number) => {
    const element = container()
    if (!element) return
    const rect = element.getBoundingClientRect()
    const length = row ? rect.width : rect.height
    resize(path, divider, share, MIN_CARD_PX / length)
  }

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const element = container()
    if (!element) return
    const rect = element.getBoundingClientRect()
    const share = row
      ? (event.clientX - rect.left) / rect.width
      : (event.clientY - rect.top) / rect.height
    moveTo(share)
  }

  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const back = row ? 'ArrowLeft' : 'ArrowUp'
    const forward = row ? 'ArrowRight' : 'ArrowDown'
    if (event.key !== back && event.key !== forward) return
    event.preventDefault()
    moveTo(boundary + (event.key === forward ? KEYBOARD_STEP : -KEYBOARD_STEP))
  }

  return (
    <div
      // A focusable window splitter (WAI-ARIA) needs a container; <hr> can't hold its handle.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="separator"
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(boundary * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Resize cards"
      tabIndex={0}
      inert={!shown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        setResizing(true)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event)
      }}
      onLostPointerCapture={() => setResizing(false)}
      onDoubleClick={() => even(path, divider)}
      onKeyDown={nudge}
      className={cn(
        'group relative flex-none outline-none',
        !resizing &&
          'transition-[width,height] duration-200 ease-out-quint motion-reduce:transition-none',
        row ? 'cursor-col-resize' : 'cursor-row-resize',
        row ? (shown ? 'w-1.5' : 'w-0') : shown ? 'h-1.5' : 'h-0',
      )}
    >
      <div
        className={cn(
          'absolute rounded-sm group-hover:bg-selected group-focus-visible:bg-ring',
          row ? 'inset-y-0 left-0.5 w-0.5' : 'inset-x-0 top-0.5 h-0.5',
        )}
      />
    </div>
  )
}
