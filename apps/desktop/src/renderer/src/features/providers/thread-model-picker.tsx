import type { Thread } from '@ferro/protocol'
import { useMemo } from 'react'

import { setThreadModel } from '@/features/threads/manage'

import { ModelLabel } from './model-label'
import { ModelPicker } from './model-picker'
import { effortFor, usable, useProviders } from './store'

/**
 * Switches the thread to another model of its own provider for the turns to come. Another provider
 * can't pick up the conversation, so only this one's models are offered.
 */
export function ThreadModelPicker({ thread }: { thread: Thread }) {
  const provider = useProviders((state) =>
    state.providers?.find((each) => each.provider === thread.provider),
  )
  const own = useMemo(() => (provider ? usable([provider]) : []), [provider])
  const models = own.at(0)?.models ?? []
  // No model chosen means the provider's default, which it lists first. One the provider no longer
  // offers stays named as it is, with nothing to pick.
  const model =
    thread.model === null ? models.at(0) : models.find((each) => each.id === thread.model)
  if (!model) return <ModelLabel thread={thread} />
  return (
    <ModelPicker
      providers={own}
      choice={{
        provider: thread.provider,
        model: model.id,
        effort: effortFor(model, thread.effort),
      }}
      onChoose={(choice) => void setThreadModel(thread.id, choice.model, choice.effort)}
    />
  )
}
