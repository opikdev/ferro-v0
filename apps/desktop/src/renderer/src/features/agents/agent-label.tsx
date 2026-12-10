import type { Thread } from '@ferro/protocol'

import { AGENT_NAMES, EFFORT_NAMES } from './names'
import { RuntimeLogo } from './runtime-logo'
import { useAgents } from './store'

/** Which agent and model a thread runs on. A thread keeps both, so this only reads. */
export function AgentLabel({ thread }: { thread: Thread }) {
  const model = useAgents((state) =>
    state.agents
      ?.find((agent) => agent.runtime === thread.runtime)
      ?.models.find((each) => each.id === thread.model),
  )
  return (
    <span className="inline-flex h-7 items-center gap-1.5 px-2 text-[12.5px] whitespace-nowrap text-subtle-foreground">
      <RuntimeLogo runtime={thread.runtime} />
      {model?.name ?? thread.model ?? AGENT_NAMES[thread.runtime]}
      {thread.effort && (
        <span className="text-muted-foreground">{EFFORT_NAMES[thread.effort]}</span>
      )}
    </span>
  )
}
