import { Target02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import type { Approach } from './store'
import { STAGE_NAMES, WORKFLOW_ORDER, WORKFLOWS } from './workflows'

export type Chosen = Exclude<Approach, null>

export interface ApproachInfo {
  id: Chosen
  name: string
  icon: IconSvgElement
  detail: string
}

const GOAL: ApproachInfo = {
  id: 'goal',
  name: 'Plan a goal',
  icon: Target02Icon,
  detail: 'The Planner splits it into tasks for you to approve',
}

export const WORKFLOW_OPTIONS: readonly ApproachInfo[] = WORKFLOW_ORDER.map((id) => ({
  id,
  name: WORKFLOWS[id].name,
  icon: WORKFLOWS[id].icon,
  detail: WORKFLOWS[id].stages.map((stage) => STAGE_NAMES[stage]).join(' › '),
}))

/** Everything the composer can hand a new thread to, in the order it offers them. */
export const APPROACHES: readonly ApproachInfo[] = [...WORKFLOW_OPTIONS, GOAL]

export function approachInfo(id: Chosen): ApproachInfo {
  return APPROACHES.find((each) => each.id === id) ?? GOAL
}
