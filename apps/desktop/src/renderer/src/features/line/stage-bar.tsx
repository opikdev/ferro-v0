import type { Line } from '@ferro/protocol'

import { cn } from '@/lib/utils'

import { WORKFLOWS } from './workflows'

/** One short segment per stage: done, the current one, and those to come. */
export function StageBar({ line }: { line: Line }) {
  const stages = WORKFLOWS[line.workflow].stages
  const at = stages.indexOf(line.stage)
  return (
    <span aria-hidden className="flex w-10.5 flex-none gap-0.5">
      {stages.map((stage, index) => (
        <span
          key={stage}
          className={cn(
            'h-0.75 flex-1 rounded-full',
            index < at && 'bg-muted-foreground',
            index === at && 'bg-primary',
            index > at && 'bg-selected',
          )}
        />
      ))}
    </span>
  )
}
