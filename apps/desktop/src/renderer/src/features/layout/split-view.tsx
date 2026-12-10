import { Fragment, useRef } from 'react'

import { cn } from '@/lib/utils'

import { CardView } from './card-view'
import { Gutter } from './gutter'
import { splitFrame } from './motion'
import { useLayout } from './store'
import { cardIds, type LayoutNode } from './tree'

interface SplitViewProps {
  node: LayoutNode
  path: readonly number[]
}

export function SplitView({ node, path }: SplitViewProps) {
  const ref = useRef<HTMLDivElement>(null)
  const hidden = useLayout((layout) => layout.motion?.card ?? null)
  const maximized = useLayout((layout) => layout.maximized)
  const resizing = useLayout((layout) => layout.resizing)
  if (node.kind === 'card') return <CardView card={node.id} />

  const frame = splitFrame(node, { hidden, maximized })

  return (
    <div
      ref={ref}
      className={cn('flex min-h-0 min-w-0 flex-1', node.axis === 'column' && 'flex-col')}
    >
      {node.children.map((child, index) => {
        const shown = frame.shown[index] ?? true
        return (
          <Fragment key={cardIds(child).join('-')}>
            {index > 0 && (
              <Gutter
                axis={node.axis}
                path={path}
                divider={index - 1}
                sizes={node.sizes}
                shown={frame.gaps[index - 1] ?? true}
                container={() => ref.current}
              />
            )}
            <div
              inert={!shown}
              className={cn(
                'flex min-h-0 min-w-0',
                !resizing &&
                  'transition-[flex-grow,opacity] duration-200 ease-out-quint motion-reduce:transition-none',
                !shown && 'opacity-0',
              )}
              style={{ flex: `${frame.grows[index] ?? 0} 1 0` }}
            >
              <SplitView node={child} path={[...path, index]} />
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}
