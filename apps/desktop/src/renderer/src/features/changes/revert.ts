import type { ThreadId } from '@ferro/protocol'

import { toast } from '@/components/ui/toast'

/** A revert can be taken back for this long; the daemon keeps the snapshot after that too. */
const UNDO_REVERT_MS = 30_000

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Puts a file, or one hunk of it, back as the last commit has it, then offers to undo that.
 * `changed` runs once the worktree moved either way, so the diff reads again.
 */
export async function revertChange(
  thread: ThreadId,
  path: string,
  hunk: number | null,
  changed: () => void,
): Promise<void> {
  const name = path.slice(path.lastIndexOf('/') + 1)
  let undo
  try {
    undo = await window.ferro.request('changes.revert', { thread, path, hunk })
  } catch (error) {
    toast.add({ type: 'error', title: `Couldn't revert ${name}`, description: errorText(error) })
    return
  }
  changed()
  const id = toast.add({
    type: 'info',
    title: hunk === null ? `Reverted ${name}` : `Reverted a change in ${name}`,
    timeout: UNDO_REVERT_MS,
    actionProps: {
      children: 'Undo',
      onClick: () => {
        toast.close(id)
        window.ferro.request('changes.undo', undo).then(changed, (error: unknown) => {
          toast.add({
            type: 'error',
            title: `Couldn't undo the revert of ${name}`,
            description: errorText(error),
          })
        })
      },
    },
  })
}
