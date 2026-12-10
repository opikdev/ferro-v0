import type { Agent, AgentModel, Effort, Runtime } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { useDaemonStatus } from '@/features/daemon/status'

/** Which agent a new thread runs on. */
export interface AgentChoice {
  runtime: Runtime
  model: string
  effort: Effort | null
}

interface AgentsState {
  /** `null` until ferrod has listed them, which takes a few seconds the first time. */
  agents: Agent[] | null
  /** The last choice made, kept for the next thread. */
  choice: AgentChoice | null
}

const STORAGE_KEY = 'ferro.agents'

export const useAgents = create<AgentsState>()(
  persist((): AgentsState => ({ agents: null, choice: null }), {
    name: STORAGE_KEY,
    partialize: ({ choice }): Pick<AgentsState, 'choice'> => ({ choice }),
  }),
)

function load(): void {
  window.ferro
    .request('agent.list', null)
    .then((agents) => useAgents.setState({ agents }))
    .catch((error: unknown) => console.error('could not list the agents:', error))
}

/** Lists the agents each time ferrod connects; returns a function that stops. */
export function syncAgents(): () => void {
  if (useDaemonStatus.getState().state === 'connected') load()
  return useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') load()
  })
}

export function choose(choice: AgentChoice): void {
  useAgents.setState({ choice })
}

/** The agents threads can run on: installed, signed in and with a model to pick. */
export function usable(agents: readonly Agent[]): Agent[] {
  return agents.filter((agent) => agent.problem === null && agent.models.length > 0)
}

/** The stored choice if it can still run, otherwise the first usable agent's default model. */
export function resolve(agents: readonly Agent[], choice: AgentChoice | null): AgentChoice | null {
  const ready = usable(agents)
  const agent = ready.find((each) => each.runtime === choice?.runtime)
  const model = agent?.models.find((each) => each.id === choice?.model)
  if (choice && model) {
    return { ...choice, effort: effortFor(model, choice.effort) }
  }
  const first = ready.at(0)
  const firstModel = first?.models.at(0)
  if (!first || !firstModel) return null
  return { runtime: first.runtime, model: firstModel.id, effort: firstModel.defaultEffort }
}

/** `wanted` when the model offers it, else the model's own default. */
export function effortFor(model: AgentModel, wanted: Effort | null): Effort | null {
  return wanted !== null && model.efforts.includes(wanted) ? wanted : model.defaultEffort
}
