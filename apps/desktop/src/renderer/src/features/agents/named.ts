import type { Agent, AgentRef, NamedAgent, ProjectId, SaveNamedAgent } from '@ferro/protocol'
import { create } from 'zustand'

import { useDaemonStatus } from '@/features/daemon/status'
import { TILE_COLORS } from '@/features/threads/project-tile'
import { attempt } from '@/features/threads/store'

import { type AgentChoice, effortFor, usable } from './store'

interface NamedAgentsState {
  /** `null` until ferrod has read their files. */
  agents: NamedAgent[] | null
}

export const useNamedAgents = create<NamedAgentsState>(() => ({ agents: null }))

export const AGENT_COLOR_NAMES = ['sky', 'amber', 'violet', 'lime', 'rose', 'teal'] as const

export type AgentColor = (typeof AGENT_COLOR_NAMES)[number]

/** Tile colours by the name an agent's file keeps, from the project tiles' set. */
export const AGENT_COLORS: Record<AgentColor, string> = {
  sky: TILE_COLORS.sky,
  amber: TILE_COLORS.amber,
  violet: TILE_COLORS.violet,
  lime: TILE_COLORS.lime,
  rose: TILE_COLORS.rose,
  teal: TILE_COLORS.teal,
}

function isColor(name: string | null): name is AgentColor {
  return AGENT_COLOR_NAMES.some((each) => each === name)
}

export function colorOf(agent: Pick<NamedAgent, 'color'>): string {
  return isColor(agent.color) ? AGENT_COLORS[agent.color] : AGENT_COLORS.sky
}

function load(): void {
  void attempt(async () => {
    const agents = await window.ferro.request('namedAgent.list', null)
    useNamedAgents.setState({ agents })
  })
}

/**
 * Reads the agents when ferrod connects, and again when the window comes back, since their
 * files can change outside Ferro. Returns a function that stops.
 */
export function syncNamedAgents(): () => void {
  if (useDaemonStatus.getState().state === 'connected') load()
  window.addEventListener('focus', load)
  const stop = useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') load()
  })
  return () => {
    window.removeEventListener('focus', load)
    stop()
  }
}

export async function saveNamedAgent(agent: SaveNamedAgent): Promise<boolean> {
  const saved = await attempt(() => window.ferro.request('namedAgent.save', agent))
  if (saved) load()
  return saved !== undefined
}

export async function deleteNamedAgent(agent: AgentRef): Promise<void> {
  await attempt(() => window.ferro.request('namedAgent.delete', agent))
  load()
}

/** The agents work in `project` can go to: its own once trusted, then the user's it doesn't shadow. */
export function rosterFor(agents: readonly NamedAgent[], project: ProjectId): NamedAgent[] {
  const own = agents.filter((agent) => agent.scope === 'project' && agent.project === project)
  const personal = agents.filter(
    (agent) => agent.scope === 'personal' && !own.some((each) => each.name === agent.name),
  )
  return [...personal, ...own.filter((agent) => agent.usable)]
}

export function useRoster(project: ProjectId | undefined): NamedAgent[] {
  const agents = useNamedAgents((state) => state.agents)
  return agents && project ? rosterFor(agents, project) : []
}

/** What runs work for `named`: its own setup where it has one and it can run, else `current`. */
export function choiceFor(
  named: NamedAgent,
  agents: readonly Agent[],
  current: AgentChoice,
): AgentChoice {
  const runtime = usable(agents).find((agent) => agent.runtime === named.runtime)
  const model = runtime?.models.find((each) => each.id === named.model) ?? runtime?.models.at(0)
  if (!runtime || !model) return current
  return {
    runtime: runtime.runtime,
    model: model.id,
    effort: effortFor(model, named.effort ?? current.effort),
  }
}
