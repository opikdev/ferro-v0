import type { ThreadId, Workflow } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { attempt } from '@/features/threads/store'

/** How the next thread is handled: down a workflow's line, planned as a goal, or neither. */
export type Approach = Workflow | 'goal' | null

interface LineChoice {
  approach: Approach
}

const STORAGE_KEY = 'ferro.line'

export const useLineChoice = create<LineChoice>()(
  persist((): LineChoice => ({ approach: 'ship' }), { name: STORAGE_KEY }),
)

export function chooseApproach(approach: Approach): void {
  useLineChoice.setState({ approach })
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
