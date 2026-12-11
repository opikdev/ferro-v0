import type { CSSProperties } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { CodeSnippet } from '@/features/code/code-snippet'
import { languageNamed } from '@/features/code/highlight'

import { useDiagram } from './mermaid'

/** A wide diagram shrinks to fit only this far, then scrolls, so its labels stay readable. */
const MIN_SCALE = 0.75
const VIEW_BOX = /viewBox="[\d.-]+ [\d.-]+ ([\d.]+) [\d.]+"/

/** Its drawn width, which an SVG image doesn't report on its own. */
function sized(svg: string): CSSProperties {
  const width = Number(svg.match(VIEW_BOX)?.[1])
  return Number.isFinite(width) && width > 0 ? { width, minWidth: width * MIN_SCALE } : {}
}

/** Source Mermaid can't draw folds past this many lines, as other code does. */
const CODE_LINES = 24

/** A Mermaid fence drawn as its diagram; source Mermaid can't draw stays code. */
export function DiagramBlock({ code }: { code: string }) {
  const svg = useDiagram(code)
  if (svg === null) {
    return (
      <div className="mb-2.5">
        <CodeSnippet
          code={code}
          language={languageNamed('mermaid')}
          label="mermaid"
          description="Diagram source"
          maxLines={CODE_LINES}
        />
      </div>
    )
  }
  return (
    <div className="mb-2.5 rounded-xl bg-card p-3">
      {svg === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="flex justify-center-safe overflow-x-auto">
          {/* As an image the drawing is inert: nothing in it can run or reach the page. */}
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
            alt="Diagram"
            style={sized(svg)}
            className="h-auto max-w-full"
          />
        </div>
      )}
    </div>
  )
}
