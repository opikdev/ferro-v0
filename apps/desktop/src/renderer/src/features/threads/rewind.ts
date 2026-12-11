import type { Attachment, ThreadId, TurnId } from '@ferro/protocol'

import { attempt, sendTurn, upsertThread } from './store'

/** Takes back `turn` and every later one, files included. */
export async function rewindTo(thread: ThreadId, turn: TurnId): Promise<boolean> {
  const rewound = await attempt(() => window.ferro.request('turn.rewind', { thread, turn }))
  if (rewound) upsertThread(rewound)
  return rewound !== undefined
}

/**
 * Sends `prompt` and its files in place of `turn`: edit and resend, or retry with the same
 * words. The files are the thread's already, so they go again as they are.
 */
export async function resend(
  thread: ThreadId,
  turn: TurnId,
  prompt: string,
  attachments: readonly Attachment[],
): Promise<boolean> {
  return (await rewindTo(thread, turn)) && sendTurn(thread, prompt, 'now', attachments)
}
