import type { Agent } from '@ferro/protocol'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

import { colorOf } from './store'

/** An agent's initial on its colour, as projects are told apart by theirs. */
export function AgentTile({
  agent,
  small = false,
}: {
  agent: Pick<Agent, 'name' | 'color'>
  small?: boolean
}) {
  return (
    <Avatar
      aria-hidden
      className={cn('after:hidden', small ? 'size-4' : 'size-4.5')}
      style={{ background: colorOf(agent) }}
    >
      <AvatarFallback
        className={cn(
          'bg-transparent font-semibold text-background',
          small ? 'text-[9.5px]' : 'text-[10.5px]',
        )}
      >
        {agent.name.charAt(0).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  )
}
