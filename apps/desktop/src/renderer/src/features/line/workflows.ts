import type { Stage, Workflow } from '@ferro/protocol'
import { FlashIcon, Rocket01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

export interface WorkflowInfo {
  name: string
  icon: IconSvgElement
  /** In order, as ferrod runs them. */
  stages: readonly Stage[]
}

export const WORKFLOWS: Record<Workflow, WorkflowInfo> = {
  ship: {
    name: 'Ship a change',
    icon: Rocket01Icon,
    stages: ['build', 'checks', 'review', 'ship', 'merge'],
  },
  quickFix: {
    name: 'Quick fix',
    icon: FlashIcon,
    stages: ['build', 'checks', 'ship'],
  },
}

/** In the order the picker offers them. */
export const WORKFLOW_ORDER: readonly Workflow[] = ['ship', 'quickFix']

export const STAGE_NAMES: Record<Stage, string> = {
  build: 'Build',
  checks: 'Checks',
  review: 'Review',
  ship: 'Ship',
  merge: 'Merge',
  done: 'Done',
}
