import type { Line, ThreadState } from '@ferro/protocol'
import { Fragment } from 'react'

import { cn } from '@/lib/utils'

import { STAGE_NAMES, WORKFLOWS } from './workflows'

/** The workflow's stations, with the one the change is at lit: lime while working, amber when
 * it waits on the user. */
export function StageRail({ line, state }: { line: Line; state: ThreadState }) {
  const workflow = WORKFLOWS[line.workflow]
  const at = line.stage === 'done' ? workflow.stages.length : workflow.stages.indexOf(line.stage)
  const waiting = line.gate !== null || (state !== 'running' && !watchingCi(line))

  return (
    <ol
      aria-label={`${workflow.name}: ${STAGE_NAMES[line.stage]}`}
      title={`Workflow: ${workflow.name}`}
      className="@container mb-4.5 flex items-center overflow-hidden rounded-xl bg-raised px-3.5 py-3"
    >
      {workflow.stages.map((stage, index) => {
        const station =
          index < at ? 'done' : index === at ? (waiting ? 'waiting' : 'current') : 'next'
        return (
          <Fragment key={stage}>
            {index > 0 && (
              <li
                aria-hidden
                className={cn(
                  'mx-2.5 h-[1.5px] min-w-2 flex-1 bg-selected @max-[480px]:mx-1.5',
                  index <= at && 'bg-muted-foreground',
                )}
              />
            )}
            <li
              aria-current={index === at ? 'step' : undefined}
              className={cn(
                'flex items-center gap-1.75 text-[12px] whitespace-nowrap text-muted-foreground',
                station === 'done' && 'text-subtle-foreground',
                station === 'current' && 'font-medium text-progress',
                station === 'waiting' && 'font-medium text-attention',
              )}
            >
              <span
                className={cn(
                  'size-2.25 flex-none rounded-full border-[1.5px] border-muted-foreground',
                  station === 'done' && 'border-subtle-foreground bg-subtle-foreground',
                  station === 'current' &&
                    'border-progress bg-card shadow-[0_0_0_4px_color-mix(in_oklch,var(--progress)_16%,transparent)]',
                  station === 'waiting' &&
                    'border-attention shadow-[0_0_0_4px_color-mix(in_oklch,var(--attention)_16%,transparent)]',
                )}
              />
              <span className={cn(index !== at && '@max-[480px]:sr-only')}>
                {STAGE_NAMES[stage]}
              </span>
            </li>
          </Fragment>
        )
      })}
    </ol>
  )
}

/** An open pull request waits on CI, not on the user. */
function watchingCi(line: Line): boolean {
  return line.stage === 'merge' && line.pr !== null
}
