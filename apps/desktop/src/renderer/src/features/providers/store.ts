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
  /** Models the user starred, each with the effort it was starred at. */
  starred: ModelChoice[]
}

const STORAGE_KEY = 'ferro.providers'

export const useProviders = create<ProvidersState>()(
  persist((): ProvidersState => ({ providers: null, choice: null, starred: [] }), {
    name: STORAGE_KEY,
    partialize: ({ choice, starred }): Pick<ProvidersState, 'choice' | 'starred'> => ({
      choice,
      starred,
    }),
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

/** Stars `choice` at its effort, or unstars the model when it's starred already. */
export function toggleStar(choice: ModelChoice): void {
  useProviders.setState(({ starred }) => {
    const same = (each: ModelChoice) =>
      each.provider === choice.provider && each.model === choice.model
    return {
      starred: starred.some(same) ? starred.filter((each) => !same(each)) : [...starred, choice],
    }
  })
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

/** Effort levels from least to most, as models list them. */
export const EFFORT_ORDER: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** `wanted` when the model offers it, else the nearest level it does, else its own default. */
export function effortFor(model: ProviderModel, wanted: Effort | null): Effort | null {
  if (wanted === null || model.efforts.length === 0) return model.defaultEffort
  if (model.efforts.includes(wanted)) return wanted
  const rank = EFFORT_ORDER.indexOf(wanted)
  const distance = (effort: Effort) => Math.abs(EFFORT_ORDER.indexOf(effort) - rank)
  return model.efforts.reduce((best, each) => (distance(each) < distance(best) ? each : best))
}
