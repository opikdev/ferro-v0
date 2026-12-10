import { Fragment, useRef } from 'react'

import { cn } from '@/lib/utils'

import { CardView } from './card-view'
import { Gutter } from './gutter'
import { cardIds, type LayoutNode } from './tree'

interface SplitViewProps {
  node: LayoutNode
  path: readonly number[]
}

export function SplitView({ node, path }: SplitViewProps) {
  const ref = useRef<HTMLDivElement>(null)
  if (node.kind === 'card') return <CardView card={node.id} />

  return (
    <div
      ref={ref}
      className={cn('flex min-h-0 min-w-0 flex-1', node.axis === 'column' && 'flex-col')}
    >
      {node.children.map((child, index) => (
        <Fragment key={cardIds(child).join('-')}>
          {index > 0 && (
            <Gutter
              axis={node.axis}
              path={path}
              divider={index - 1}
              sizes={node.sizes}
              container={() => ref.current}
            />
          )}
          <div className="flex min-h-0 min-w-0" style={{ flex: `${node.sizes[index] ?? 0} 1 0` }}>
            <SplitView node={child} path={[...path, index]} />
          </div>
        </Fragment>
      ))}
    </div>
  )
}
