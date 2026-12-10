import type { ThreadId, Workflow } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { attempt } from '@/features/threads/store'

interface LineChoice {
  /** The workflow the next thread runs down; `null` for none. */
  workflow: Workflow | null
}

const STORAGE_KEY = 'ferro.line'

export const useLineChoice = create<LineChoice>()(
  persist((): LineChoice => ({ workflow: 'ship' }), { name: STORAGE_KEY }),
)

export function chooseWorkflow(workflow: Workflow | null): void {
  useLineChoice.setState({ workflow })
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
