import type { Effort, GoalTasks, Thread, ThreadId } from '@ferro/protocol'

import { showError, showUndo } from '@/features/notices/show'

import { attempt, dropThread, upsertThread, useThreads } from './store'

function titleOf(id: ThreadId): string {
  return useThreads.getState().threads.find((thread) => thread.id === id)?.title ?? 'the thread'
}

/** Shows the new title at once and puts the old one back if ferrod refuses it. */
export async function renameThread(id: ThreadId, title: string): Promise<void> {
  const before = useThreads.getState().threads.find((thread) => thread.id === id)
  if (!before || title.trim() === '' || title.trim() === before.title) return
  upsertThread({ ...before, title: title.trim() })
  try {
    upsertThread(await window.ferro.request('thread.rename', { thread: id, title }))
  } catch (error) {
    upsertThread(before)
    showError(`Couldn't rename “${before.title}”`, messageOf(error))
  }
}

/** Shows the new model at once and puts the old one back if ferrod refuses it. */
export async function setThreadModel(
  id: ThreadId,
  model: string,
  effort: Effort | null,
): Promise<void> {
  const before = useThreads.getState().threads.find((thread) => thread.id === id)
  if (!before) return
  upsertThread({ ...before, model, effort })
  try {
    upsertThread(await window.ferro.request('thread.setModel', { thread: id, model, effort }))
  } catch (error) {
    upsertThread(before)
    showError(`Couldn't switch the model of “${before.title}”`, messageOf(error))
  }
}

export async function pinThreads(ids: readonly ThreadId[], pinned: boolean): Promise<void> {
  const threads = await Promise.all(
    ids.map((id) => attempt(() => window.ferro.request('thread.pin', { thread: id, pinned }))),
  )
  for (const thread of threads) if (thread) upsertThread(thread)
}

/** Archives each, then offers to bring them all back. */
export async function archiveThreads(ids: readonly ThreadId[]): Promise<ThreadId[]> {
  const titles = new Map(ids.map((id) => [id, titleOf(id)]))
  const results = await Promise.allSettled(
    ids.map((id) => window.ferro.request('thread.archive', { thread: id })),
  )
  const archived: ThreadId[] = []
  for (const [index, result] of results.entries()) {
    const id = ids[index]
    if (id === undefined) continue
    if (result.status === 'fulfilled') {
      dropThread(id)
      archived.push(id)
    } else {
      showError(`Couldn't archive “${titles.get(id)}”`, messageOf(result.reason))
    }
  }
  if (archived.length > 0) {
    const [only] = archived
    showUndo(
      archived.length === 1 && only
        ? `Archived “${titles.get(only)}”`
        : `Archived ${archived.length} threads`,
      () => void unarchiveThreads(archived),
    )
  }
  return archived
}

export async function unarchiveThreads(ids: readonly ThreadId[]): Promise<Thread[]> {
  const threads = await Promise.all(
    ids.map((id) => attempt(() => window.ferro.request('thread.unarchive', { thread: id }))),
  )
  const restored = threads.filter((thread) => thread !== undefined)
  for (const thread of restored) upsertThread(thread)
  return restored
}

/** One at a time, so their git operations don't contend for the repository's lock. */
export async function deleteThreads(
  ids: readonly ThreadId[],
  tasks: GoalTasks | null,
): Promise<void> {
  for (const id of ids) {
    const title = titleOf(id)
    try {
      // oxlint-disable-next-line no-await-in-loop -- one at a time, as said above
      await window.ferro.request('thread.delete', { thread: id, tasks })
      dropThread(id)
    } catch (error) {
      showError(`Couldn't delete “${title}”`, messageOf(error))
    }
  }
}

export function stopThreads(ids: readonly ThreadId[]): void {
  for (const id of ids) void attempt(() => window.ferro.request('turn.interrupt', { thread: id }))
}

export function stopGoal(goal: ThreadId): void {
  void attempt(() => window.ferro.request('goal.interrupt', { goal }))
}

/** Unread is the client's own mark: a finish newer than when the user last looked. */
export function markUnread(ids: readonly ThreadId[], unread: boolean): void {
  useThreads.setState((state) => {
    const seen = { ...state.seen }
    for (const id of ids) seen[id] = unread ? 0 : Date.now()
    return { seen }
  })
}

export function isUnread(thread: Thread, seen: Partial<Record<ThreadId, number>>): boolean {
  return thread.updatedAt > (seen[thread.id] ?? 0)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
