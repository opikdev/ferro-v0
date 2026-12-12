import type { ThreadId, TurnId } from '@ferro/protocol'

import { attempt, openThread, upsertThread } from './store'

/** Starts a new thread from `turn`, its files as the turn left them, and opens it beside. */
export async function forkFrom(thread: ThreadId, turn: TurnId): Promise<void> {
  const forked = await attempt(() => window.ferro.request('turn.fork', { thread, turn }))
  if (!forked) return
  upsertThread(forked)
  openThread(forked.id, 'beside')
}
