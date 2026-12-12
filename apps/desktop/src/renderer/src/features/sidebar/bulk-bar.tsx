import {
  Archive02Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  StopIcon,
} from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'
import { ButtonGroup } from '@/components/ui/button-group'
import { useEscape } from '@/features/commands/escape'
import { useTasks } from '@/features/tasks/store'
import { useThreads } from '@/features/threads/store'

import { archive, askDelete, setUnread, stop } from './act'
import { groupOf } from './order'
import { clearSelection, useSidebarUi } from './store'

/** What can be done to every selected thread at once; a verb shows only if it fits them all. */
export function BulkBar() {
  const selected = useSidebarUi((ui) => ui.selected)
  const threads = useThreads((state) => state.threads)
  const tasks = useTasks((state) => state.tasks)
  useEscape(clearSelection, selected.length > 0)
  const chosen = threads.filter((thread) => selected.includes(thread.id))
  if (chosen.length === 0) return null

  const groups = chosen.map((thread) => groupOf(thread, tasks, threads))
  const allDone = groups.every((group) => group === 'done')
  const allRunning = chosen.every((thread) => thread.state === 'running')
  const ids = chosen.map((thread) => thread.id)

  return (
    <ButtonGroup
      role="toolbar"
      aria-label="Selected threads"
      className="w-auto flex-none items-center gap-px rounded-lg bg-raised py-1 pr-1 pl-3 shadow-popover *:data-slot:rounded-md!"
    >
      <span className="mr-auto text-[12px] text-subtle-foreground tabular-nums">
        {chosen.length} selected
      </span>
      {allDone && (
        <IconAction
          icon={CheckmarkCircle02Icon}
          label="Mark as read"
          onClick={() => setUnread(ids, false)}
        />
      )}
      {allDone && (
        <IconAction icon={Archive02Icon} label="Archive" onClick={() => void archive(ids)} />
      )}
      {allRunning && <IconAction icon={StopIcon} label="Stop" onClick={() => stop(ids)} />}
      <IconAction icon={Delete02Icon} label="Delete…" onClick={() => askDelete(ids)} />
      <IconAction icon={Cancel01Icon} label="Clear selection" onClick={clearSelection} />
    </ButtonGroup>
  )
}
