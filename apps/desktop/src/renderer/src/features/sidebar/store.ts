import type { ProjectId, Provider, Thread, ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { useLayout } from '@/features/layout/store'
import { attempt, useThreads } from '@/features/threads/store'

import type { Group } from './order'

/** What the list shows: live threads, or the ones put away. */
export type SidebarView = 'active' | 'archived'

interface SidebarPrefs {
  open: boolean
  folded: Record<Group, boolean>
  /** Goals the user folded or unfolded; others show their tasks unless they're done. */
  goalFolds: Partial<Record<ThreadId, boolean>>
  hiddenProjects: ProjectId[]
  hiddenProviders: Provider[]
}

const STORAGE_KEY = 'ferro.sidebar'

/** Done starts folded: finished work is there when wanted, out of the way when not. */
export const useSidebar = create<SidebarPrefs>()(
  persist(
    (): SidebarPrefs => ({
      open: true,
      folded: { needsYou: false, working: false, done: true },
      goalFolds: {},
      hiddenProjects: [],
      hiddenProviders: [],
    }),
    { name: STORAGE_KEY },
  ),
)

interface SidebarUi {
  view: SidebarView
  archived: Thread[] | null
  selected: ThreadId[]
  /** Where a ⇧-click range starts. */
  anchor: ThreadId | null
  renaming: ThreadId | null
  /** Threads waiting on the delete confirmation. */
  deleting: ThreadId[]
  /** In a narrow window the sidebar floats over the cards, and starts closed. */
  narrow: boolean
  overlayOpen: boolean
  /** A row that just opened from elsewhere, flashed so the eye finds it. */
  revealed: ThreadId | null
  /** Shown by the user while there's no thread to list; else it waits for the first. */
  openEmpty: boolean
}

export const useSidebarUi = create<SidebarUi>()(() => ({
  view: 'active',
  archived: null,
  selected: [],
  anchor: null,
  renaming: null,
  deleting: [],
  narrow: false,
  overlayOpen: false,
  revealed: null,
  openEmpty: false,
}))

/** Before the first thread there's nothing to list, so the sidebar stays out of the way. */
function noThreads(state: { loaded: boolean; threads: readonly Thread[] }): boolean {
  return state.loaded && state.threads.length === 0
}

/** Whether the sidebar takes room beside the cards. It steps aside while a card is maximized. */
export function useSidebarShown(): boolean {
  const open = useSidebar((sidebar) => sidebar.open)
  const narrow = useSidebarUi((ui) => ui.narrow)
  const maximized = useLayout((layout) => layout.maximized)
  const empty = useThreads(noThreads)
  const openEmpty = useSidebarUi((ui) => ui.openEmpty)
  return open && !narrow && maximized === null && (!empty || openEmpty)
}

/** Showing the sidebar while a card is maximized restores the other cards too. */
export function toggleSidebar(): void {
  if (useSidebarUi.getState().narrow) {
    useSidebarUi.setState((ui) => ({ overlayOpen: !ui.overlayOpen }))
    return
  }
  if (noThreads(useThreads.getState())) {
    const showing = useSidebar.getState().open && useSidebarUi.getState().openEmpty
    useSidebar.setState({ open: true })
    useSidebarUi.setState({ openEmpty: !showing })
    return
  }
  const { maximized, toggleMaximized } = useLayout.getState()
  if (maximized !== null) {
    toggleMaximized(maximized.slot, maximized.card)
    useSidebar.setState({ open: true })
    return
  }
  useSidebar.setState((sidebar) => ({ open: !sidebar.open }))
}

export function setFolded(group: Group, folded: boolean): void {
  useSidebar.setState((sidebar) => ({ folded: { ...sidebar.folded, [group]: folded } }))
}

export function setGoalFolded(goal: ThreadId, folded: boolean): void {
  useSidebar.setState((sidebar) => ({ goalFolds: { ...sidebar.goalFolds, [goal]: folded } }))
}

export function clearSelection(): void {
  useSidebarUi.setState({ selected: [], anchor: null })
}

const NARROW_QUERY = '(max-width: 899px)'

/** Follows the window's width; returns a function that stops. */
export function syncNarrow(): () => void {
  const query = window.matchMedia(NARROW_QUERY)
  const apply = () => useSidebarUi.setState({ narrow: query.matches, overlayOpen: false })
  apply()
  query.addEventListener('change', apply)
  return () => query.removeEventListener('change', apply)
}

export function clearFilter(): void {
  useSidebar.setState({ hiddenProjects: [], hiddenProviders: [] })
}

/** Fetches the archived threads for the Archived view. */
export async function loadArchived(): Promise<void> {
  const archived = await attempt(() => window.ferro.request('thread.archived', null))
  useSidebarUi.setState({ archived: archived ?? [] })
}

export function showView(view: SidebarView): void {
  useSidebarUi.setState({ view, selected: [], anchor: null, archived: null })
  if (view === 'archived') void loadArchived()
}
