import type { Effort, Agent, Provider } from '@ferro/protocol'

/*
 * Dev only: agents kept in memory, saved and deleted as ferrod would without touching
 * any files.
 */

const PROVIDERS: readonly Provider[] = ['claude', 'codex', 'antigravity']
const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

const AGENT_METHODS = new Set(['agent.list', 'agent.save', 'agent.delete'])

const agents: Agent[] = [
  {
    name: 'Copywriter',
    description: 'Product and UI copy: plain words, sentence case, no hype.',
    instructions:
      'Write for the reader’s goal in plain words, sentence case.\nButtons are specific verbs. Errors say what happened and how to fix it.\nBefore you finish, list every string you changed with its file and line.',
    provider: 'claude',
    model: 'opus',
    effort: 'high',
    color: 'amber',
    scope: 'personal',
    project: null,
    usable: true,
  },
  {
    name: 'Test writer',
    description: 'Tests that pin behaviour: edge cases first, no snapshots.',
    instructions:
      'Write tests before touching the code. Cover empty, boundary and error cases.\nEach test checks one behaviour by its outcome; never assert on internals.\nBreak the code once to prove each new test catches it.',
    provider: 'codex',
    model: null,
    effort: 'medium',
    color: 'teal',
    scope: 'project',
    project: 'p-otto',
    usable: true,
  },
]

export function isSampleAgentCall(method: string): boolean {
  return AGENT_METHODS.has(method)
}

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

function sameHome(agent: Agent, params: unknown): boolean {
  return (
    agent.scope === field(params, 'scope') &&
    (agent.scope === 'personal' || agent.project === field(params, 'project'))
  )
}

export function callSampleAgent(method: string, params: unknown): unknown {
  switch (method) {
    case 'agent.list':
      return agents
    case 'agent.save': {
      const previous = field(params, 'previous')
      const name = String(field(params, 'name')).trim()
      const taken = agents.some(
        (each) => sameHome(each, params) && each.name === name && each.name !== previous,
      )
      if (taken) throw new Error(`there's already an agent named ${name} there`)
      const text = (key: string) => {
        const value = field(params, key)
        return typeof value === 'string' && value !== '' ? value : null
      }
      const saved: Agent = {
        name,
        description: text('description') ?? '',
        instructions: text('instructions') ?? '',
        provider: PROVIDERS.find((each) => each === field(params, 'provider')) ?? null,
        model: text('model'),
        effort: EFFORTS.find((each) => each === field(params, 'effort')) ?? null,
        color: text('color'),
        scope: field(params, 'scope') === 'project' ? 'project' : 'personal',
        project: text('project'),
        usable: true,
      }
      const at = agents.findIndex((each) => sameHome(each, params) && each.name === previous)
      if (at === -1) agents.push(saved)
      else agents[at] = saved
      return saved
    }
    case 'agent.delete': {
      const at = agents.findIndex(
        (each) => sameHome(each, params) && each.name === field(params, 'name'),
      )
      if (at !== -1) agents.splice(at, 1)
      return null
    }
    default:
      return null
  }
}
