import type { NamedAgent } from '@ferro/protocol'

import { cn } from '@/lib/utils'

import { colorOf } from './named'

/** A named agent's initial on its colour, as projects are told apart by theirs. */
export function AgentTile({
  agent,
  small = false,
}: {
  agent: Pick<NamedAgent, 'name' | 'color'>
  small?: boolean
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center rounded-full font-semibold text-background',
        small ? 'size-4 text-[9.5px]' : 'size-4.5 text-[10.5px]',
      )}
      style={{ background: colorOf(agent) }}
    >
      {agent.name.charAt(0).toUpperCase()}
    </span>
  )
}
