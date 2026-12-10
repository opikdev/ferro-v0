import type { Stage } from '@ferro/protocol'
import { Loading03Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'

const WORK: Partial<Record<Stage, string>> = {
  checks: "Running the project's checks",
  review: 'The Reviewer is reading the change',
  ship: 'Committing and opening the pull request',
  merge: 'Merging',
}

/** What Ferro is doing between turns, while the line runs. */
export function LineWork({ stage }: { stage: Stage }) {
  const work = WORK[stage]
  if (!work) return null
  return (
    <div className="mt-4 mb-1 flex items-center gap-2 text-[12.5px] text-subtle-foreground">
      <Icon icon={Loading03Icon} className="animate-spin" />
      {work}
    </div>
  )
}
