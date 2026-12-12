import type {
  ProviderReadiness,
  GitIdentity,
  Notice,
  Project,
  ProjectColor,
  ProjectSuggestion,
  Readiness,
  Provider,
  Terminal,
} from '@ferro/protocol'

/*
 * Dev only: the sample projects, and what the first run checks, answered in memory. With
 * FERRO_SAMPLE_FIRST_RUN=1 there are no projects or threads yet, Claude Code is signed out and
 * Codex isn't installed; installs and sign-ins pretend to run and never touch the Mac. With
 * FERRO_SAMPLE_INSTALL_FAILS=1 every install fails. The rest goes to ferrod.
 */

const DAY = 24 * 60 * 60_000
const now = Date.now()
/** Where sample folders live, so adding one is answered here rather than by ferrod. */
const SAMPLE_ROOT = '/samples/'
export const FIRST_RUN = process.env.FERRO_SAMPLE_FIRST_RUN === '1'
const INSTALL_FAILS = process.env.FERRO_SAMPLE_INSTALL_FAILS === '1'

const project = (
  id: string,
  name: string,
  color: ProjectColor,
  letters: string,
  more: Partial<Project> = {},
): Project => ({
  id,
  name,
  color,
  letters,
  path: `${SAMPLE_ROOT}${name}`,
  defaultBranch: 'main',
  addedAt: now - 30 * DAY,
  trust: 'trusted',
  missing: false,
  scratch: false,
  ...more,
})

export const projects: Project[] = FIRST_RUN
  ? []
  : [
      project('p-ferro', 'ferro', 'rose', 'F'),
      project('p-otto', 'otto', 'amber', 'O', { trust: 'review' }),
      project('p-web', 'web', 'sky', 'W'),
      // A plain folder outside git: its threads work in the folder itself.
      project('p-notes', 'notes', 'violet', 'N', { defaultBranch: null }),
      // A project whose folder was moved away.
      project('p-legacy', 'legacy-api', 'teal', 'L', { missing: true }),
    ]

const suggestion = (name: string, sessions: number, recent: number, days: number, git = true) => ({
  path: `${SAMPLE_ROOT}${name}`,
  name,
  git,
  sessions,
  recent,
  lastUsed: now - days * DAY,
})

/** Folders the sample's agent CLIs worked in, as if read from their sessions. */
const suggestions: ProjectSuggestion[] = [
  suggestion('storefront', 41, 18, 0),
  suggestion('billing-api', 12, 7, 1),
  suggestion('design-system', 5, 3, 3),
  suggestion('dotfiles', 2, 1, 14),
  suggestion('blog', 1, 0, 40),
  suggestion('Documents', 6, 4, 2, false),
]

/** Where each sample agent is at: `null` when it isn't installed. */
const providerStates: Record<Provider, 'signedOut' | 'signedIn' | null> = FIRST_RUN
  ? { claude: 'signedOut', codex: null, antigravity: null }
  : { claude: 'signedIn', codex: 'signedIn', antigravity: null }
const SAMPLE_COMMITTER: GitIdentity = { name: 'Sam Doe', email: 'sam@example.com' }
const committers = new Map<string, GitIdentity>()

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

function find(params: unknown): Project {
  const id = field(params, 'project')
  const found = projects.find((each) => each.id === id)
  if (!found) throw new Error(`there's no project ${String(id)}`)
  return found
}

/** How long a sample step takes, as if it installed or the user finished in the browser. */
const STEP_MS: Record<'install' | 'signIn', number> = { install: 6000, signIn: 4000 }
/** What a sample step prints, as the real one does. */
const STEP_LINES: Record<'install' | 'signIn', string[]> = {
  install: ['Downloading…\r\n', 'Installing to ~/.local/bin…\r\n'],
  signIn: [
    'Opening your browser to sign in…\r\n',
    'If it didn’t open, visit https://example.com/oauth/authorize?code=sample\r\n',
  ],
}
const STEP_AGENT: Partial<Record<string, Provider>> = {
  installClaude: 'claude',
  signInClaude: 'claude',
  installCodex: 'codex',
  signInCodex: 'codex',
  installAntigravity: 'antigravity',
  signInAntigravity: 'antigravity',
}

/** Starts the ids of sample setup terminals, so their calls are answered here. */
const SETUP_TERMINAL = 't-setup-'
/** Each running sample step's terminal and the timer that ends it. */
const running = new Map<string, { terminal: Terminal; timer: NodeJS.Timeout }>()
/** What each sample setup terminal printed, for its details. */
const printed = new Map<string, string>()

let send: ((notice: Notice) => void) | undefined

export function startSampleProjects(broadcast: (notice: Notice) => void): void {
  send = broadcast
}

const SAMPLE_CALLS = new Set([
  'setup.run',
  'project.list',
  'project.suggest',
  'project.update',
  'project.remove',
  'project.locate',
  'project.init',
  'project.create',
  'project.committer',
  'project.setCommitter',
  'setup.check',
])

/** Whether a project call is answered here: every one on a sample project or folder. */
export function isSampleProjectCall(method: string, params: unknown): boolean {
  if (SAMPLE_CALLS.has(method)) return true
  const terminal = field(params, 'terminal')
  if (typeof terminal === 'string' && terminal.startsWith(SETUP_TERMINAL)) return true
  const path = field(params, 'path')
  return method === 'project.add' && typeof path === 'string' && path.startsWith(SAMPLE_ROOT)
}

function isProject(value: unknown): value is Project {
  return typeof field(value, 'id') === 'string' && typeof field(value, 'path') === 'string'
}

/** Stands in for a setup step: prints what it would, then ends with the agent installed or
 * signed in. */
function runSetup(params: unknown): Terminal {
  const step = String(field(params, 'step'))
  const kind = step.startsWith('install') ? 'install' : 'signIn'
  const terminal: Terminal = {
    id: `${SETUP_TERMINAL}${Date.now().toString(36)}`,
    thread: null,
    purpose: 'setup',
    command: step,
    state: 'running',
    exitCode: null,
    urls: [],
    port: null,
    busy: false,
    startedAt: Date.now(),
  }
  let offset = 0
  printed.set(terminal.id, STEP_LINES[kind].join(''))
  setTimeout(() => {
    for (const data of STEP_LINES[kind]) {
      send?.({ method: 'terminal.output', params: { terminal: terminal.id, offset, data } })
      offset += data.length
    }
  }, 300)
  const fails = kind === 'install' && INSTALL_FAILS
  const timer = setTimeout(() => {
    running.delete(terminal.id)
    const agent = STEP_AGENT[step]
    if (agent && !fails) providerStates[agent] = kind === 'install' ? 'signedOut' : 'signedIn'
    const exitCode = fails ? 1 : 0
    send?.({
      method: 'terminal.updated',
      params: { ...terminal, state: fails ? 'crashed' : 'exited', exitCode },
    })
  }, STEP_MS[kind])
  running.set(terminal.id, { terminal, timer })
  return terminal
}

function stopSetup(params: unknown): null {
  const run = running.get(String(field(params, 'terminal')))
  if (!run) return null
  clearTimeout(run.timer)
  running.delete(run.terminal.id)
  send?.({ method: 'terminal.updated', params: { ...run.terminal, state: 'stopped' } })
  return null
}

/** Tells the app a sample project changed, after the reply, as ferrod's notice comes. */
export function announceSampleProject(changed: Project): void {
  setTimeout(() => send?.({ method: 'project.updated', params: changed }), 0)
}

/** Keeps a project ferrod added, so the sample list shows it too. */
export function adoptSampleProject(added: unknown): void {
  if (!isProject(added)) return
  const at = projects.findIndex((each) => each.id === added.id)
  if (at < 0) projects.push(added)
  else projects[at] = added
}

const ACCOUNTS: Record<Provider, { plan: string; account: string | null }> = {
  claude: { plan: FIRST_RUN ? 'Pro' : 'Max', account: 'sam@example.com' },
  codex: { plan: 'Plus', account: 'sam@example.com' },
  antigravity: { plan: '', account: null },
}
const VERSIONS: Record<Provider, string> = {
  claude: '2.1.341',
  codex: '0.171.0',
  antigravity: '1.5.20',
}
const PROGRAMS: Record<Provider, string> = { claude: 'claude', codex: 'codex', antigravity: 'agy' }

function providers(): ProviderReadiness[] {
  return (['claude', 'codex', 'antigravity'] as const).map((provider) => {
    const state = providerStates[provider]
    const signedIn = state === 'signedIn'
    return {
      provider,
      version: state === null ? null : VERSIONS[provider],
      signedIn: signedIn ? 'yes' : 'no',
      plan: signedIn ? ACCOUNTS[provider].plan : null,
      account: signedIn ? ACCOUNTS[provider].account : null,
      fit: { kind: 'works' as const },
      managed: false,
      path: state === null ? null : `/usr/local/bin/${PROGRAMS[provider]}`,
    }
  })
}

function readiness(params: unknown): Readiness {
  const asked = field(params, 'project')
  const onGitHub = asked === undefined || asked === null || asked === 'p-web'
  return {
    providers: providers(),
    git: { installed: true },
    github: onGitHub ? { installed: true, signedIn: 'yes', account: 'sam-doe' } : null,
  }
}

export function callSampleProject(method: string, params: unknown): unknown {
  switch (method) {
    case 'project.list':
      return projects
    case 'project.suggest':
      return suggestions.filter((each) => !projects.some((known) => known.path === each.path))
    case 'project.add': {
      const path = String(field(params, 'path'))
      const name = path.slice(SAMPLE_ROOT.length)
      const existing = projects.find((each) => each.path === path)
      if (existing) return existing
      const added = project(`p-${name}`, name, 'lime', name.charAt(0).toUpperCase(), {
        addedAt: Date.now(),
        trust: 'notNeeded',
      })
      projects.push(added)
      return added
    }
    case 'project.update': {
      const found = find(params)
      const name = field(params, 'name')
      const color = field(params, 'color')
      const letters = field(params, 'letters')
      if (typeof name === 'string') {
        if (name.trim() === '') throw new Error('a name needs 1 to 60 characters')
        found.name = name.trim()
      }
      if (typeof color === 'string') Object.assign(found, { color })
      if (typeof letters === 'string' && letters.trim() !== '') {
        const trimmed = letters.trim()
        found.letters = trimmed.charAt(0).toUpperCase() + trimmed.slice(1, 2)
      }
      return found
    }
    case 'project.remove': {
      const found = find(params)
      projects.splice(projects.indexOf(found), 1)
      return null
    }
    case 'project.locate': {
      const found = find(params)
      found.path = String(field(params, 'path'))
      found.missing = false
      return found
    }
    case 'project.init':
      return Object.assign(find(params), { defaultBranch: 'main' })
    case 'project.create': {
      const name = String(field(params, 'name')).trim()
      if (name === '') throw new Error("a folder name can't be empty or hold a slash")
      if (projects.some((each) => each.name === name))
        throw new Error(`there's already a folder named ${name} there`)
      const created = project(`p-${name}`, name, 'lime', name.charAt(0).toUpperCase(), {
        addedAt: Date.now(),
        trust: 'notNeeded',
      })
      projects.push(created)
      return created
    }
    case 'project.committer':
      return committers.get(find(params).id) ?? SAMPLE_COMMITTER
    case 'project.setCommitter': {
      const committer = {
        name: String(field(params, 'name')).trim(),
        email: String(field(params, 'email')).trim(),
      }
      if (committer.name === '' || !committer.email.includes('@'))
        throw new Error('git needs a name and an email address')
      committers.set(find(params).id, committer)
      return committer
    }
    case 'setup.check':
      return readiness(params)
    case 'setup.run':
      return runSetup(params)
    case 'terminal.scrollback': {
      const data = printed.get(String(field(params, 'terminal'))) ?? ''
      return { data, end: data.length }
    }
    case 'terminal.stop':
      return stopSetup(params)
    case 'terminal.write':
    case 'terminal.resize':
    case 'terminal.close':
      return null
    default:
      throw new Error(`no sample answer for ${method}`)
  }
}
