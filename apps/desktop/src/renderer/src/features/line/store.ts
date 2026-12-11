import type { ThreadId, WorkIn, Workflow } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { attempt } from '@/features/threads/store'

/** How the next thread is handled: down a workflow's line, planned as a goal, or neither. */
export type Approach = Workflow | 'goal' | null

interface LineChoice {
  approach: Approach
  /** Where a task's agent works; a workflow needs a worktree of its own. */
  workIn: WorkIn
}

const STORAGE_KEY = 'ferro.line'

export const useLineChoice = create<LineChoice>()(
  persist((): LineChoice => ({ approach: 'ship', workIn: 'worktree' }), { name: STORAGE_KEY }),
)

function isWorkflow(approach: Approach): approach is Workflow {
  return approach !== null && approach !== 'goal'
}

export function chooseApproach(approach: Approach): void {
  useLineChoice.setState((state) => ({
    approach,
    workIn: isWorkflow(approach) ? 'worktree' : state.workIn,
  }))
}

export function chooseWorkIn(workIn: WorkIn): void {
  useLineChoice.setState((state) => ({
    workIn,
    approach: workIn === 'checkout' && isWorkflow(state.approach) ? null : state.approach,
  }))
}

export function ship(thread: ThreadId): void {
  void attempt(() => window.ferro.request('line.ship', { thread }))
}

export function merge(thread: ThreadId): void {
  void attempt(() => window.ferro.request('line.merge', { thread }))
}

export function setMergeWhenGreen(thread: ThreadId, on: boolean): void {
  void attempt(() => window.ferro.request('line.setMergeWhenGreen', { thread, on }))
}
