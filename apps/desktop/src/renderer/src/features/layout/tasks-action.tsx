import { IconAction } from '@/components/icon'
import { cn } from '@/lib/utils'

import { KIND_INFO } from './kinds'
import { useLayout } from './store'

/** On the new-thread card, swaps the composer for every project's tasks and back. */
export function TasksAction() {
  const shown = useLayout((layout) => layout.newView === 'board')
  const setNewView = useLayout((layout) => layout.setNewView)
  return (
    <IconAction
      icon={KIND_INFO.board.icon}
      label={shown ? 'Back to new thread' : 'Tasks'}
      {...(shown ? {} : { command: 'showBoard' as const })}
      onClick={() => setNewView(shown ? 'compose' : 'board')}
      className={cn(shown && 'bg-selected text-foreground hover:bg-selected')}
    />
  )
}
