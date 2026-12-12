import type { Effort, Provider, ProviderInfo, ProviderModel } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { useDaemonStatus } from '@/features/daemon/status'

/** Which provider, model and effort a new thread runs on. */
export interface ModelChoice {
  provider: Provider
  model: string
  effort: Effort | null
}

interface ProvidersState {
  /** `null` until ferrod has listed them, which takes a few seconds the first time. */
  providers: ProviderInfo[] | null
  /** The last choice made, kept for the next thread. */
  choice: ModelChoice | null
}

const STORAGE_KEY = 'ferro.providers'

export const useProviders = create<ProvidersState>()(
  persist((): ProvidersState => ({ providers: null, choice: null }), {
    name: STORAGE_KEY,
    partialize: ({ choice }): Pick<ProvidersState, 'choice'> => ({ choice }),
  }),
)

function load(): void {
  window.ferro
    .request('provider.list', null)
    .then((providers) => useProviders.setState({ providers }))
    .catch((error: unknown) => console.error('could not list the providers:', error))
}

/** Lists the providers each time ferrod connects; returns a function that stops. */
export function syncProviders(): () => void {
  if (useDaemonStatus.getState().state === 'connected') load()
  return useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') load()
  })
}

export function choose(choice: ModelChoice): void {
  useProviders.setState({ choice })
}

/** The providers threads can run on: installed, signed in and with a model to pick. */
export function usable(providers: readonly ProviderInfo[]): ProviderInfo[] {
  return providers.filter((provider) => provider.problem === null && provider.models.length > 0)
}

/** The stored choice if it can still run, otherwise the first usable provider's default model. */
export function resolve(
  providers: readonly ProviderInfo[],
  choice: ModelChoice | null,
): ModelChoice | null {
  const ready = usable(providers)
  const provider = ready.find((each) => each.provider === choice?.provider)
  const model = provider?.models.find((each) => each.id === choice?.model)
  if (choice && model) {
    return { ...choice, effort: effortFor(model, choice.effort) }
  }
  const first = ready.at(0)
  const firstModel = first?.models.at(0)
  if (!first || !firstModel) return null
  return { provider: first.provider, model: firstModel.id, effort: firstModel.defaultEffort }
}

/** `wanted` when the model offers it, else the model's own default. */
export function effortFor(model: ProviderModel, wanted: Effort | null): Effort | null {
  return wanted !== null && model.efforts.includes(wanted) ? wanted : model.defaultEffort
}
