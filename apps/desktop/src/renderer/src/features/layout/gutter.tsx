import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'

import { cn } from '@/lib/utils'

import { boxStyle } from './frame-style'
import type { GutterFrame } from './rects'
import { GAP_PX, minLength } from './room'
import { useLayout } from './store'

const KEYBOARD_STEP = 0.02
const KEYBOARD_STEP_LARGE = 0.1

interface GutterProps {
  frame: GutterFrame
  workspace: () => HTMLElement | null
}

/**
 * The divider between two cards: drag or use the arrow keys (⇧ for bigger steps) to resize,
 * double-click to even them.
 */
export function Gutter({ frame, workspace }: GutterProps) {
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
    if (span && span.length > 0) resize(path, divider, share, minLength(axis) / span.length)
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
      onDoubleClick={() => even(path, divider)}
      onKeyDown={nudge}
      style={style}
      className={cn(
        'group absolute z-10',
        !resizing &&
          'transition-[left,top,width,height,opacity] duration-200 ease-out-quint motion-reduce:transition-none',
        row ? 'cursor-col-resize' : 'cursor-row-resize',
        !shown && 'opacity-0',
      )}
    >
      <div
        className={cn(
          'absolute rounded-[2px] group-hover:bg-selected group-focus-visible:bg-ring',
          row ? 'inset-y-0 left-0.5 w-0.5' : 'inset-x-0 top-0.5 h-0.5',
        )}
      />
    </div>
  )
}
