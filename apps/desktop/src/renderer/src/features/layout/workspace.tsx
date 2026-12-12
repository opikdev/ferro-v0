import { type CSSProperties, useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'

import { cn } from '@/lib/utils'

import { ColumnBody } from './column'
import { ColumnHeader } from './column-header'
import { type Slot, toolsKey } from './columns'
import { ColumnGutter } from './gutter'
import { GAP_PX } from './room'
import { useLayout } from './store'

const EASE =
  'transition-[left,width,opacity] duration-200 ease-out-quint motion-reduce:transition-none'

/**
 * One or two thread columns side by side; with two, each has a header over its cards. A column
 * that doesn't show (no room for two, or a card maximized) stays mounted out of sight.
 */
export function Workspace() {
  const keys = useLayout(
    useShallow((layout) => layout.columns.map((column) => toolsKey(column.thread))),
  )
  const shown = useLayout(useShallow((layout) => [...layout.shown]))
  const split = useLayout((layout) => layout.split)
  // One column needs no header of its own: its thread card says whose it is.
  const two = keys.length > 1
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

  const both = shown.length > 1 && shown.every(Boolean)
  const half = GAP_PX / 2
  const boxes: CSSProperties[] = keys.map((_, index) => {
    if (!both) return { left: 0, width: '100%' }
    return index === 0
      ? { left: 0, width: `calc(${split * 100}% - ${half}px)` }
      : {
          left: `calc(${split * 100}% + ${half}px)`,
          width: `calc(${(1 - split) * 100}% - ${half}px)`,
        }
  })

  return (
    <main ref={ref} className="relative min-h-0 min-w-0 flex-1">
      {keys.map((key, index) => {
        const slot: Slot = index === 1 ? 1 : 0
        const visible = shown[index] ?? true
        return (
          <div
            key={key}
            data-column={slot}
            inert={!visible}
            className={cn(
              'absolute inset-y-0 flex flex-col',
              !resizing && EASE,
              !visible && 'invisible opacity-0',
            )}
            style={boxes[index]}
          >
            {two && <ColumnHeader slot={slot} />}
            <ColumnBody slot={slot} />
          </div>
        )
      })}
      {both && <ColumnGutter split={split} workspace={() => ref.current} />}
    </main>
  )
}
