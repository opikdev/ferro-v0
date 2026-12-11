import type { Thread } from '@ferro/protocol'
import { useMemo } from 'react'

import { setThreadModel } from '@/features/threads/manage'

import { AgentLabel } from './agent-label'
import { ModelPicker } from './model-picker'
import { effortFor, usable, useAgents } from './store'

/**
 * Switches the thread to another model of its own agent for the turns to come. Another agent
 * can't pick up the conversation, so only this one's models are offered.
 */
export function ThreadModelPicker({ thread }: { thread: Thread }) {
  const agent = useAgents((state) => state.agents?.find((each) => each.runtime === thread.runtime))
  const own = useMemo(() => (agent ? usable([agent]) : []), [agent])
  const models = own.at(0)?.models ?? []
  // No model chosen means the agent's default, which it lists first. One the agent no longer
  // offers stays named as it is, with nothing to pick.
  const model =
    thread.model === null ? models.at(0) : models.find((each) => each.id === thread.model)
  if (!model) return <AgentLabel thread={thread} />
  return (
    <ModelPicker
      agents={own}
      choice={{ runtime: thread.runtime, model: model.id, effort: effortFor(model, thread.effort) }}
      onChoose={(choice) => void setThreadModel(thread.id, choice.model, choice.effort)}
    />
  )
}
