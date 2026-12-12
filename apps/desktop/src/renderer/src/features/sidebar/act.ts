import type { GoalTasks, Thread, ThreadId } from '@ferro/protocol'

import { focusedColumn } from '@/features/layout/columns'
import { useLayout } from '@/features/layout/store'
import {
  archiveThreads,
  deleteThreads,
  markUnread,
  pinThreads,
  stopThreads,
} from '@/features/threads/manage'
import { newThread, openThread } from '@/features/threads/store'

import type { Group } from './order'
import { clearSelection, loadArchived, setGoalFolded, useSidebar, useSidebarUi } from './store'

/** The rows as the list shows them, top to bottom, for ranges and for what opens next. */
let visibleOrder: readonly ThreadId[] = []

export function setVisibleOrder(order: readonly ThreadId[]): void {
  visibleOrder = order
}

export function rowsInOrder(): readonly ThreadId[] {
  return visibleOrder
}

/** The thread the user is in; none while they draft a new one. */
function selectedThread(): ThreadId | null {
  return focusedColumn(useLayout.getState()).thread
}

/** ⌥↑ and ⌥↓: the thread above or below the open one, as the list shows them. */
export function openAdjacent(step: -1 | 1): void {
  const current = selectedThread()
  const at = current === null ? -1 : visibleOrder.indexOf(current)
  const next = at === -1 ? visibleOrder.at(step === 1 ? 0 : -1) : visibleOrder[at + step]
  if (next) openThread(next)
}

/** Where to go if the open thread leaves with `leaving`: the next row below, else above. */
interface Successor {
  leavingCurrent: boolean
  next: ThreadId | undefined
}

function successor(leaving: readonly ThreadId[]): Successor {
  const current = selectedThread()
  // With two columns, the other one takes the room; with one, the list moves on.
  const single = useLayout.getState().columns.length === 1
  if (current === null || !single || !leaving.includes(current))
    return { leavingCurrent: false, next: undefined }
  const at = visibleOrder.indexOf(current)
  const stays = (id: ThreadId) => !leaving.includes(id)
  return {
    leavingCurrent: true,
    next: visibleOrder.slice(at + 1).find(stays) ?? visibleOrder.slice(0, at).findLast(stays),
  }
}

function moveOn({ leavingCurrent, next }: Successor, gone: readonly ThreadId[]): void {
  if (gone.length === 0) return
  useLayout.getState().releaseThreads(gone)
  if (!leavingCurrent) return
  if (!next) {
    newThread()
    return
  }
  // With focus in the list, it follows, so E or ⌘⌫ can go on down it.
  const inList = Boolean(document.activeElement?.closest('nav[aria-label="Sidebar"]'))
  openThread(next)
  if (inList) {
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus(),
    )
  }
}

/**
 * A plain click opens; ⌘ opens beside the thread the user is in, or with rows selected (or no
 * room for two), adds to the selection; ⇧ selects the range from the last pick.
 */
export function clickRow(id: ThreadId, event: { metaKey: boolean; shiftKey: boolean }): void {
  const { selected, anchor } = useSidebarUi.getState()
  if (event.metaKey && selected.length === 0 && canOpenBeside(id)) {
    openThread(id, 'beside')
    return
  }
  if (event.metaKey) {
    useSidebarUi.setState({
      selected: selected.includes(id) ? selected.filter((each) => each !== id) : [...selected, id],
      anchor: id,
    })
    return
  }
  if (event.shiftKey) {
    const from = visibleOrder.indexOf(anchor ?? selectedThread() ?? id)
    const to = visibleOrder.indexOf(id)
    if (from !== -1 && to !== -1) {
      const [start, end] = from < to ? [from, to] : [to, from]
      useSidebarUi.setState({ selected: visibleOrder.slice(start, end + 1) })
      return
    }
  }
  clearSelection()
  openThread(id)
  if (useSidebarUi.getState().narrow) useSidebarUi.setState({ overlayOpen: false })
}

/** Whether `id` can open in a column beside: there's room for two, and it isn't the one in focus. */
export function canOpenBeside(id: ThreadId): boolean {
  const layout = useLayout.getState()
  return layout.fitsBeside() && focusedColumn(layout).thread !== id
}

export function toggleSelected(id: ThreadId): void {
  clickRow(id, { metaKey: true, shiftKey: false })
}

export function startRename(id: ThreadId): void {
  useSidebarUi.setState({ renaming: id })
}

export async function archive(ids: readonly ThreadId[]): Promise<void> {
  const after = successor(ids)
  const archived = await archiveThreads(ids)
  clearSelection()
  moveOn(after, archived)
}

export function askDelete(ids: readonly ThreadId[]): void {
  useSidebarUi.setState({ deleting: [...ids] })
}

export async function confirmDelete(tasks: GoalTasks | null): Promise<void> {
  const ids = useSidebarUi.getState().deleting
  useSidebarUi.setState({ deleting: [] })
  const after = successor(ids)
  await deleteThreads(ids, tasks)
  clearSelection()
  moveOn(after, ids)
  if (useSidebarUi.getState().view === 'archived') void loadArchived()
}

export function togglePin(threads: readonly Thread[]): void {
  const pin = threads.some((thread) => thread.pinnedAt === null)
  void pinThreads(
    threads.map((thread) => thread.id),
    pin,
  )
}

export function stop(ids: readonly ThreadId[]): void {
  stopThreads(ids)
}

export function setUnread(ids: readonly ThreadId[], unread: boolean): void {
  markUnread(ids, unread)
  clearSelection()
}

/** A goal shows its tasks unless the user folded it, or it's done and they haven't opened it. */
export function goalFolded(goal: ThreadId, group: Group): boolean {
  return useSidebar.getState().goalFolds[goal] ?? group === 'done'
}

export function toggleGoal(goal: ThreadId, group: Group): void {
  setGoalFolded(goal, !goalFolded(goal, group))
}
