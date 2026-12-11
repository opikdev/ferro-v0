import { useEffect, useLayoutEffect, useRef } from 'react'

import { Button } from '@/components/ui/button'
import { CodeTokens } from '@/features/code/code-tokens'
import { useHighlight } from '@/features/code/use-highlight'
import { cn } from '@/lib/utils'

import type { Lines } from './store'

/**
 * Lines go in blocks the browser can skip laying out while off screen, so a long file opens as
 * fast as a short one.
 */
const LINES_PER_BLOCK = 200
const LINE_HEIGHT_PX = 19
const BAR_GAP_PX = 4

interface CodeViewProps {
  path: string
  text: string
  wrap: boolean
  lines: Lines | null
  onPick: (lines: Lines | null) => void
  /** Who "Ask" sends the picked lines to, such as "Claude". */
  agent: string
  onAsk: (lines: Lines, code: string) => void
}

/**
 * A text file with line numbers, highlighted once its language loads. A click on a number picks
 * that line, shift-click or a drag picks a range, and the bar after the pick asks the agent about it.
 */
export function CodeView({ path, text, wrap, lines, onPick, agent, onAsk }: CodeViewProps) {
  const rows = (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n')
  const tokens = useHighlight(text, path)
  const blocks = Array.from({ length: Math.ceil(rows.length / LINES_PER_BLOCK) }, (_, index) => ({
    first: index * LINES_PER_BLOCK + 1,
    rows: rows.slice(index * LINES_PER_BLOCK, (index + 1) * LINES_PER_BLOCK),
  }))
  const gutter = `${String(rows.length).length + 2}ch`
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const dragFrom = useRef<number | null>(null)
  const picked = (line: number) => lines !== null && line >= lines.start && line <= lines.end
  const code = lines ? rows.slice(lines.start - 1, lines.end).join('\n') : ''

  const start = lines?.start
  // A pick made elsewhere, such as a link to `file.ts:42`, scrolls into view.
  useEffect(() => {
    if (start === undefined) return
    const row = root.current?.querySelector(`[data-line="${start}"]`)
    const box = row?.closest('[data-slot=file-scroll]')?.getBoundingClientRect()
    const at = row?.getBoundingClientRect()
    if (row && box && at && (at.top < box.top || at.bottom > box.bottom)) {
      row.scrollIntoView({ block: 'center' })
    }
  }, [start])

  // The bar hangs under the last picked line; blocks clip what overflows them, so it sits outside.
  // Measured after every render, as wrapping and new text both move the line.
  useLayoutEffect(() => {
    const row = root.current?.querySelector(`[data-line="${lines?.end}"]`)
    const box = root.current?.getBoundingClientRect()
    if (bar.current && row && box) {
      bar.current.style.top = `${row.getBoundingClientRect().bottom - box.top + BAR_GAP_PX}px`
    }
  })

  useEffect(() => {
    const stop = () => {
      dragFrom.current = null
    }
    window.addEventListener('pointerup', stop)
    return () => window.removeEventListener('pointerup', stop)
  }, [])

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Esc clears a pick made with the mouse; the bar's buttons are the keyboard's way in.
    <div
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && lines) {
          event.stopPropagation()
          onPick(null)
        }
      }}
      onPointerOver={(event) => {
        const line = lineAt(event.target)
        if (dragFrom.current !== null && line !== null) {
          onPick({ start: Math.min(dragFrom.current, line), end: Math.max(dragFrom.current, line) })
        }
      }}
      className={cn(
        'relative min-w-fit py-2 font-mono text-[12px] leading-[19px] tracking-normal',
        wrap && 'min-w-0',
      )}
    >
      {blocks.map((block) => (
        <div
          key={block.first}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: `auto ${block.rows.length * LINE_HEIGHT_PX}px`,
          }}
        >
          {block.rows.map((row, index) => {
            const number = block.first + index
            return (
              <div
                key={number}
                data-line={number}
                className={cn('flex', picked(number) && 'bg-primary/9')}
              >
                <span
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    event.preventDefault()
                    if (event.shiftKey && lines) {
                      onPick({
                        start: Math.min(lines.start, number),
                        end: Math.max(lines.start, number),
                      })
                      return
                    }
                    dragFrom.current = number
                    onPick({ start: number, end: number })
                  }}
                  style={{ width: gutter }}
                  className={cn(
                    'sticky left-0 flex-none cursor-pointer bg-background pr-3 pl-2 text-right text-faint select-none hover:text-muted-foreground',
                    picked(number) && 'bg-transparent text-primary hover:text-primary',
                  )}
                >
                  {number}
                </span>
                <span
                  className={cn(
                    'min-w-0 pr-4 select-text',
                    wrap ? '[overflow-wrap:anywhere] whitespace-pre-wrap' : 'whitespace-pre',
                  )}
                >
                  <CodeTokens tokens={tokens?.[number - 1]} text={row} />
                </span>
              </div>
            )
          })}
        </div>
      ))}
      {lines && (
        <div
          ref={bar}
          role="toolbar"
          aria-label={
            lines.start === lines.end
              ? `Line ${lines.start}`
              : `Lines ${lines.start} to ${lines.end}`
          }
          style={{ left: gutter }}
          className="absolute z-10 flex gap-1 rounded-lg bg-popover p-1 font-sans shadow-lg ring-1 ring-border"
        >
          <Button size="pick" onClick={() => onAsk(lines, code)}>
            Ask {agent}
          </Button>
          <Button size="pick" variant="ghost" onClick={() => void window.ferro.copyText(code)}>
            Copy
          </Button>
        </div>
      )}
    </div>
  )
}

function lineAt(target: EventTarget): number | null {
  const row = target instanceof Element ? target.closest<HTMLElement>('[data-line]') : null
  return row ? Number(row.dataset.line) : null
}
