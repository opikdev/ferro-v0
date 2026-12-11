import type {
  CheckCommand,
  ProjectConfig,
  ProjectConfigView,
  ProjectSetup,
  SetupReview,
  SpendDay,
} from '@ferro/protocol'

import { announceSampleProject, projects } from './sample-projects'

/*
 * Dev only: what sample projects keep in .ferro/project.toml, what they run, and a week of spend,
 * answered in memory, with the checks ferrod makes on a save.
 */

const MAX_ROUNDS = 5
const DAY = 24 * 60 * 60_000
const DETECTED: CheckCommand[] = [
  { name: 'test', run: 'pnpm test' },
  { name: 'lint', run: 'pnpm lint' },
  { name: 'typecheck', run: 'pnpm typecheck' },
]

const configs = new Map<string, ProjectConfigView>([
  [
    'p-ferro',
    {
      config: {
        setup: 'pnpm install',
        copy: ['.env'],
        dev: null,
        checks: null,
        fixRounds: 2,
      },
      detectedDev: 'pnpm dev',
      detectedChecks: DETECTED,
      uncommitted: true,
      error: null,
    },
  ],
  [
    'p-otto',
    {
      config: {
        setup: 'bun install && bun run db:migrate',
        copy: [],
        dev: null,
        checks: null,
        fixRounds: 2,
      },
      detectedDev: 'bun dev',
      detectedChecks: [],
      uncommitted: false,
      error: null,
    },
  ],
])

const EMPTY_SETUP: ProjectSetup = {
  hooks: [],
  mcpServers: [],
  plugins: [],
  agents: [],
  commands: [],
}
const FERRO_SETUP = { kind: 'setup', name: 'setup', run: 'pnpm install' } as const

/** What each sample project runs now, and what the user last trusted. */
const setups = new Map<string, SetupReview>([
  [
    'p-ferro',
    {
      current: {
        ...EMPTY_SETUP,
        hooks: [{ event: 'PostToolUse', command: 'pnpm exec oxfmt --write "$FILE"' }],
        mcpServers: [{ name: 'linear', command: 'https://mcp.linear.app/sse' }],
        commands: [FERRO_SETUP],
      },
      trusted: {
        ...EMPTY_SETUP,
        hooks: [{ event: 'PostToolUse', command: 'pnpm exec oxfmt --write "$FILE"' }],
        mcpServers: [{ name: 'linear', command: 'https://mcp.linear.app/sse' }],
        commands: [FERRO_SETUP],
      },
    },
  ],
  [
    'p-otto',
    {
      current: {
        ...EMPTY_SETUP,
        hooks: [
          { event: 'PreToolUse', command: 'node scripts/guard.js --strict' },
          { event: 'Stop', command: 'say done' },
        ],
        mcpServers: [{ name: 'postgres', command: 'npx -y @modelcontextprotocol/server-postgres' }],
        plugins: ['frontend-design'],
        commands: [{ kind: 'setup', name: 'setup', run: 'bun install && bun run db:migrate' }],
      },
      trusted: {
        ...EMPTY_SETUP,
        hooks: [
          { event: 'PreToolUse', command: 'node scripts/guard.js' },
          { event: 'Stop', command: 'say done' },
        ],
        plugins: ['frontend-design', 'old-helper'],
      },
    },
  ],
])

const SAMPLE_CALLS = new Set([
  'project.config',
  'project.setConfig',
  'project.review',
  'project.setup',
  'project.setTrust',
  'spend.history',
])

export function isSampleConfigCall(method: string): boolean {
  return SAMPLE_CALLS.has(method)
}

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

function view(project: string): ProjectConfigView {
  return (
    configs.get(project) ?? {
      config: { setup: null, copy: [], dev: null, checks: null, fixRounds: 2 },
      detectedDev: null,
      detectedChecks: [],
      uncommitted: false,
      error: null,
    }
  )
}

function text(value: string | null): string | null {
  return value?.trim() ? value.trim() : null
}

function isConfig(value: unknown): value is ProjectConfig {
  return typeof field(value, 'fixRounds') === 'number' && Array.isArray(field(value, 'copy'))
}

/** Refuses what ferrod refuses, in its words. */
function tidy(config: ProjectConfig): ProjectConfig {
  if (config.fixRounds < 1 || config.fixRounds > MAX_ROUNDS)
    throw new Error(`Fix rounds go from 1 to ${MAX_ROUNDS}.`)
  const checks = config.checks?.map((check) => ({ name: check.name.trim(), run: check.run.trim() }))
  if (checks?.some((check) => check.name === '' || check.run === ''))
    throw new Error('Each check needs a name and a command.')
  const twice = checks?.find((check, at) =>
    checks.slice(0, at).some((each) => each.name === check.name),
  )
  if (twice) throw new Error(`There's already a check named ${twice.name}.`)
  return {
    setup: text(config.setup),
    copy: config.copy.map((path) => path.trim()).filter((path) => path !== ''),
    dev: text(config.dev),
    checks: checks ?? null,
    fixRounds: config.fixRounds,
  }
}

/** A week where the projects spent something most days, today last. */
function history(): SpendDay[] {
  const spent: Record<string, number[]> = {
    'p-ferro': [1.82, 0, 3.4, 2.15, 0.6, 4.12, 1.37],
    'p-otto': [0.4, 0.9, 0, 0, 1.25, 0.3, 0.52],
    'p-web': [0, 0, 0.18, 0, 0, 0, 0],
  }
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(Date.now() - (6 - index) * DAY)
    return {
      date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      projects: Object.entries(spent)
        .filter(([, dollars]) => (dollars[index] ?? 0) > 0)
        .map(([project, dollars]) => ({
          project,
          micros: Math.round((dollars[index] ?? 0) * 1_000_000),
        })),
    }
  })
}

export function callSampleConfig(method: string, params: unknown): unknown {
  const project = String(field(params, 'project'))
  switch (method) {
    case 'project.config':
      return view(project)
    case 'project.setConfig': {
      const asked = field(params, 'config')
      if (!isConfig(asked)) throw new Error('not a project config')
      const config = tidy(asked)
      const next = { ...view(project), config, uncommitted: true }
      configs.set(project, next)
      return next
    }
    case 'project.review':
      return setups.get(project) ?? { current: EMPTY_SETUP, trusted: null }
    case 'project.setup':
      return (setups.get(project) ?? { current: EMPTY_SETUP }).current
    case 'project.setTrust': {
      const found = projects.find((each) => each.id === project)
      if (!found) throw new Error(`there's no project ${project}`)
      const trusted = field(params, 'trusted') === true
      const setup = setups.get(project)
      if (setup) setups.set(project, { ...setup, trusted: trusted ? setup.current : null })
      found.trust = trusted ? 'trusted' : setup ? 'review' : 'notNeeded'
      announceSampleProject(found)
      return found
    }
    case 'spend.history':
      return history()
    default:
      throw new Error(`no sample answer for ${method}`)
  }
}
