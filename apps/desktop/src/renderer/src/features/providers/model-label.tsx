import type { Thread } from '@ferro/protocol'

import { PROVIDER_NAMES, EFFORT_NAMES } from './names'
import { ProviderLogo } from './provider-logo'
import { useProviders } from './store'

/** Which provider and model a thread runs on. A thread keeps both, so this only reads. */
export function ModelLabel({ thread }: { thread: Thread }) {
  const model = useProviders((state) =>
    state.providers
      ?.find((provider) => provider.provider === thread.provider)
      ?.models.find((each) => each.id === thread.model),
  )
  return (
    <span className="inline-flex h-7 items-center gap-1.5 px-2 text-[12.5px] whitespace-nowrap text-subtle-foreground">
      <ProviderLogo provider={thread.provider} />
      {model?.name ?? thread.model ?? PROVIDER_NAMES[thread.provider]}
      {thread.effort && (
        <span className="text-muted-foreground">{EFFORT_NAMES[thread.effort]}</span>
      )}
    </span>
  )
}
