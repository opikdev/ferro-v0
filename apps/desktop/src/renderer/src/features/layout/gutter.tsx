import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'

import { cn } from '@/lib/utils'

import type { Slot } from './columns'
import { boxStyle } from './frame-style'
import type { GutterFrame } from './rects'
import { GAP_PX, minLength } from './room'
import { useLayout } from './store'

const KEYBOARD_STEP = 0.02
const KEYBOARD_STEP_LARGE = 0.1

interface GutterProps {
  slot: Slot
  frame: GutterFrame
  /** The column's body, which the frame's shares are of. */
  workspace: () => HTMLElement | null
}

const HANDLE =
  'group absolute z-10 transition-[left,top,width,height,opacity] duration-200 ease-out-quint motion-reduce:transition-none'

/** The line a divider draws while hovered or focused. */
function Line({ row }: { row: boolean }) {
  return (
    <div
      className={cn(
        'absolute rounded-[2px] group-hover:bg-selected group-focus-visible:bg-ring',
        row ? 'inset-y-0 left-0.5 w-0.5' : 'inset-x-0 top-0.5 h-0.5',
      )}
    />
  )
}

/**
 * The divider between two cards: drag or use the arrow keys (⇧ for bigger steps) to resize,
 * double-click to even them.
 */
export function Gutter({ slot, frame, workspace }: GutterProps) {
  const resize = useLayout((layout) => layout.resize)
  const even = useLayout((layout) => layout.even)
  const resizing = useLayout((layout) => layout.resizing)
  const setResizing = useLayout((layout) => layout.setResizing)
  const { axis, path, divider, sizes, split, at, shown } = frame
  const row = axis === 'row'
  const boundary = sizes.slice(0, divider + 1).reduce((sum, size) => sum + size, 0)

  /** The split's length in pixels and where it starts on screen. */
  const measure = () => {
    const rect = workspace()?.getBoundingClientRect()
    if (!rect) return undefined
    return row
      ? { start: rect.left + split.x * rect.width, length: split.w * rect.width }
      : { start: rect.top + split.y * rect.height, length: split.h * rect.height }
  }

  const moveTo = (share: number) => {
    const span = measure()
    if (span && span.length > 0) resize(slot, path, divider, share, minLength(axis) / span.length)
  }

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const span = measure()
    if (!span || span.length <= 0) return
    moveTo(((row ? event.clientX : event.clientY) - span.start) / span.length)
  }

  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const back = row ? 'ArrowLeft' : 'ArrowUp'
    const forward = row ? 'ArrowRight' : 'ArrowDown'
    const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP
    if (event.key === 'Home') moveTo(0)
    else if (event.key === 'End') moveTo(1)
    else if (event.key === back) moveTo(boundary - step)
    else if (event.key === forward) moveTo(boundary + step)
    else return
    event.preventDefault()
  }

  const along = row ? { ...split, x: at, w: 0 } : { ...split, y: at, h: 0 }
  const box = boxStyle(along)
  const style: CSSProperties = row
    ? { ...box, left: `calc(${at * 100}% - ${GAP_PX / 2}px)`, width: GAP_PX }
    : { ...box, top: `calc(${at * 100}% - ${GAP_PX / 2}px)`, height: GAP_PX }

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
      tabIndex={shown ? 0 : -1}
      inert={!shown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        setResizing(true)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event)
      }}
      onLostPointerCapture={() => setResizing(false)}
      onDoubleClick={() => even(slot, path, divider)}
      onKeyDown={nudge}
      style={style}
      className={cn(
        HANDLE,
        resizing && 'transition-none',
        row ? 'cursor-col-resize' : 'cursor-row-resize',
        !shown && 'opacity-0',
      )}
    >
      <Line row={row} />
    </div>
  )
}

/**
 * The divider between the two columns, at `split` of the width: drag or use the arrow keys to
 * share the width, double-click to even it.
 */
export function ColumnGutter({
  split,
  workspace,
}: {
  split: number
  workspace: () => HTMLElement | null
}) {
  const resizing = useLayout((layout) => layout.resizing)
  const resizeColumns = useLayout((layout) => layout.resizeColumns)
  const evenColumns = useLayout((layout) => layout.evenColumns)
  const setResizing = useLayout((layout) => layout.setResizing)

  const moveTo = (clientX: number) => {
    const rect = workspace()?.getBoundingClientRect()
    if (rect && rect.width > GAP_PX)
      resizeColumns((clientX - rect.left - GAP_PX / 2) / (rect.width - GAP_PX))
  }

  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP
    if (event.key === 'ArrowLeft') resizeColumns(split - step)
    else if (event.key === 'ArrowRight') resizeColumns(split + step)
    else return
    event.preventDefault()
  }

  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a focusable splitter needs a container
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={Math.round(split * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Resize columns"
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        setResizing(true)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(event.clientX)
      }}
      onLostPointerCapture={() => setResizing(false)}
      onDoubleClick={evenColumns}
      onKeyDown={nudge}
      style={{ left: `calc(${split * 100}% - ${GAP_PX / 2}px)`, width: GAP_PX }}
      className={cn(HANDLE, 'inset-y-0 cursor-col-resize', resizing && 'transition-none')}
    >
      <Line row />
    </div>
  )
}
