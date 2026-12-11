import type { ProjectSetup } from '@ferro/protocol'

import { PROJECT_FILE } from '@/features/line/project-file'

export type ItemStatus = 'new' | 'changed' | 'same' | 'removed'

/** One thing a project runs, beside what it was when the user last trusted it. */
export interface SetupItem {
  key: string
  name: string
  /** What runs: a command, an address, a plugin's name or an agent's instructions. */
  text: string
  /** What it was when trusted, for one that changed. */
  before: string | null
  /** The file it comes from, from the project's folder. */
  source: string
  status: ItemStatus
}

export interface SetupGroup {
  title: string
  items: SetupItem[]
}

interface Entry {
  key: string
  name: string
  text: string
  source: string
}

const CLAUDE_SETTINGS = '.claude/settings.json'
const MCP_FILE = '.mcp.json'

/** Each kind of thing a setup has, keyed so the same one can be found in another setup. */
function entries(setup: ProjectSetup): { title: string; entries: Entry[] }[] {
  const seen = new Map<string, number>()
  return [
    {
      title: 'Hooks',
      entries: setup.hooks.map((hook) => {
        // An event can have several hooks; they're told apart by their order.
        const nth = seen.get(hook.event) ?? 0
        seen.set(hook.event, nth + 1)
        return {
          key: `${hook.event}#${nth}`,
          name: hook.event,
          text: hook.command,
          source: CLAUDE_SETTINGS,
        }
      }),
    },
    {
      title: 'MCP servers',
      entries: setup.mcpServers.map((server) => ({
        key: server.name,
        name: server.name,
        text: server.command,
        source: MCP_FILE,
      })),
    },
    {
      title: 'Plugins',
      entries: setup.plugins.map((plugin) => ({
        key: plugin,
        name: plugin,
        text: plugin,
        source: CLAUDE_SETTINGS,
      })),
    },
    {
      title: 'Named agents',
      entries: setup.agents.map((agent) => ({
        key: agent.path,
        name: agent.path.split('/').at(-1) ?? agent.path,
        text: agent.text,
        source: agent.path,
      })),
    },
    {
      title: 'Commands',
      entries: setup.commands.map((command) => ({
        key: `${command.kind}:${command.name}`,
        name: command.kind === 'check' ? `check ${command.name}` : command.name,
        text: command.run,
        source: PROJECT_FILE,
      })),
    },
  ]
}

/**
 * What the project runs now, each item marked against the setup last trusted: everything is
 * new when nothing was. What the trusted setup had and the current one doesn't is listed too.
 */
export function compareSetup(current: ProjectSetup, trusted: ProjectSetup | null): SetupGroup[] {
  const before = trusted ? entries(trusted) : null
  return entries(current)
    .map(({ title, entries: now }, index) => {
      const then = before?.[index]?.entries ?? []
      const items: SetupItem[] = now.map((entry) => {
        const old = then.find((each) => each.key === entry.key)
        const status: ItemStatus =
          before === null || !old ? 'new' : old.text === entry.text ? 'same' : 'changed'
        return { ...entry, before: status === 'changed' ? (old?.text ?? null) : null, status }
      })
      const removed = then
        .filter((old) => !now.some((entry) => entry.key === old.key))
        .map((old): SetupItem => ({
          key: old.key,
          name: old.name,
          text: old.text,
          source: old.source,
          before: null,
          status: 'removed',
        }))
      return { title, items: [...items, ...removed] }
    })
    .filter((group) => group.items.length > 0)
}
