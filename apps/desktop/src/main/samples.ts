import type {
  AgentCommand,
  Attachment,
  Effort,
  Line,
  Notice,
  Project,
  Task,
  Thread,
  ThreadEvent,
} from '@ferro/protocol'

import { appendSample, sampleEvents } from './sample-events'
import { SAMPLE_IMAGE_PATH, SAMPLE_IMAGE_SVG } from './sample-showcase'

/*
 * Dev only: with FERRO_SAMPLES=1, the window sees these threads instead of ferrod's, one for
 * every case the sidebar draws, and the sidebar's own actions change them in memory. Everything
 * else still goes to ferrod.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** A finished thread that changes this long after the list loads shows as new. */
const UNREAD_AFTER_MS = 1500
/** Enough older merges that Done offers "Show N more". */
const OLD_MERGES = 14

const now = Date.now()
/** Fresh ids each launch, so what the window remembers as seen never matches a new sample. */
const LAUNCH = now.toString(36)

const project = (id: string, name: string): Project => ({
  id,
  name,
  path: `/samples/${name}`,
  defaultBranch: 'main',
  addedAt: now - 30 * DAY,
  trust: 'trusted',
})

const projects: Project[] = [
  project('p-ferro', 'ferro'),
  project('p-otto', 'otto'),
  project('p-web', 'web'),
  // A plain folder outside git: its threads work in the folder itself.
  { ...project('p-notes', 'notes'), defaultBranch: null },
]

const line = (stage: Line['stage'], more: Partial<Line> = {}): Line => ({
  workflow: 'ship',
  stage,
  rounds: 0,
  gate: null,
  pr: null,
  mergeWhenGreen: false,
  ...more,
})

const pr = (number: number, ci: 'pending' | 'passed' | 'failed' = 'passed') => ({
  number,
  url: `https://example.com/pull/${number}`,
  head: 'abc1234',
  ci,
})

let serial = 0
const thread = (title: string, ago: number, more: Partial<Thread> = {}): Thread => {
  serial += 1
  const id = `s-${LAUNCH}-${serial}`
  return {
    id,
    project: 'p-ferro',
    title,
    kind: 'task',
    goal: null,
    runtime: 'claude',
    model: null,
    effort: null,
    state: 'idle',
    worktree: {
      path: `/samples/worktrees/${id}`,
      branch: `ferro/${id}`,
      base: 'abc1234',
      target: 'main',
    },
    line: null,
    createdAt: now - ago - HOUR,
    updatedAt: now - ago,
    archivedAt: null,
    pinnedAt: null,
    asks: null,
    queue: { prompts: [], paused: false },
    ...more,
  }
}

const task = (goal: Thread, title: string, more: Partial<Task> = {}): Task => {
  serial += 1
  return {
    id: `t-${LAUNCH}-${serial}`,
    goal: goal.id,
    project: goal.project,
    title,
    prompt: title,
    criteria: [],
    blockedBy: [],
    state: 'started',
    thread: null,
    createdAt: goal.createdAt,
    ...more,
  }
}

/** A goal's task thread, listed under its goal rather than on its own. */
const piece = (goal: Thread, title: string, more: Partial<Thread>): [Thread, Task] => {
  const child = thread(title, 5 * MINUTE, { goal: goal.id, project: goal.project, ...more })
  return [child, task(goal, title, { thread: child.id })]
}

const threads: Thread[] = []
const tasks: Task[] = []
const add = (...list: Thread[]) => threads.push(...list)

// Needs you: one row for every reason a thread waits
add(
  thread('Backfill invoice totals', 2 * MINUTE, {
    state: 'needsYou',
    line: line('build'),
    asks: { type: 'approval', summary: 'Run the migrations' },
    pinnedAt: now - DAY,
  }),
  thread('Set up the docs site', 5 * MINUTE, {
    state: 'needsYou',
    runtime: 'codex',
    project: 'p-web',
    asks: { type: 'approval', summary: 'Install dependencies with pnpm' },
  }),
  thread('Add retry to webhook sender', 8 * MINUTE, {
    state: 'needsYou',
    line: line('build'),
    asks: {
      type: 'question',
      prompts: ['Should retries back off exponentially or at a fixed interval?'],
    },
  }),
  thread('Pick a search backend', 11 * MINUTE, {
    state: 'needsYou',
    project: 'p-otto',
    asks: {
      type: 'question',
      prompts: ['Which index?', 'Hosted or local?', 'Index archived threads?'],
    },
  }),
  thread('Write the deploy script', 12 * MINUTE, {
    state: 'needsYou',
    asks: { type: 'approval', summary: 'Create scripts/deploy.sh' },
  }),
  thread('Post the release notes', 13 * MINUTE, {
    state: 'needsYou',
    asks: { type: 'approval', summary: 'Post a message to #releases in Slack' },
  }),
  thread('Split the settings store', 14 * MINUTE, {
    state: 'needsYou',
    line: line('build'),
    asks: { type: 'planReview' },
  }),
  thread('Dark mode for the editor', 18 * MINUTE, {
    state: 'needsYou',
    line: line('ship', { gate: { type: 'ship' } }),
  }),
  thread('Fix token refresh race', 25 * MINUTE, {
    state: 'needsYou',
    project: 'p-otto',
    line: line('merge', { gate: { type: 'merge' }, pr: pr(142) }),
  }),
  thread('Migrate billing to Stripe v2', 40 * MINUTE, {
    state: 'needsYou',
    runtime: 'codex',
    line: line('merge', {
      gate: { type: 'stuck', reason: 'The pull request was closed without merging.' },
      pr: pr(139, 'failed'),
    }),
  }),
  thread('Explain the auth flow', HOUR, { state: 'failed', project: 'p-web' }),
  thread(
    'Refactor the session store so reconnecting after sleep never drops unsent drafts or duplicates messages',
    2 * HOUR,
    { state: 'needsYou', asks: { type: 'question', prompts: ['Keep drafts per device?'] } },
  ),
)
const proposals = thread('Team billing', 30 * MINUTE, { kind: 'goal', project: 'p-otto' })
add(proposals)
tasks.push(
  task(proposals, 'Seats on the plan', { state: 'draft', thread: null }),
  task(proposals, 'Invite flow', { state: 'draft', thread: null }),
  task(proposals, 'Usage per member', { state: 'draft', thread: null }),
)
const onboarding = thread('Onboarding revamp', 20 * MINUTE, { kind: 'goal', project: 'p-web' })
add(onboarding)
{
  const [waits, waitsTask] = piece(onboarding, 'Welcome screen copy', {
    state: 'needsYou',
    line: line('build'),
    asks: { type: 'question', prompts: ['Friendly or formal?'] },
  })
  const [runs, runsTask] = piece(onboarding, 'Invite teammates step', {
    state: 'running',
    line: line('build'),
  })
  const [merged, mergedTask] = piece(onboarding, 'Track onboarding events', {
    line: line('done', { pr: pr(131) }),
  })
  add(waits, runs, merged)
  tasks.push(
    waitsTask,
    runsTask,
    mergedTask,
    task(onboarding, 'Empty states for new teams', { state: 'draft', thread: null }),
  )
}

// Working
add(
  thread('Dark mode for settings', 3 * MINUTE, {
    state: 'running',
    line: line('build'),
    queue: {
      prompts: [
        { id: 'q-1', prompt: 'Also cover the high-contrast theme', attachments: [] },
        { id: 'q-2', prompt: 'Then update the screenshots in the docs', attachments: [] },
      ],
      paused: false,
    },
  }),
  thread('Speed up cold start', 9 * MINUTE, {
    state: 'running',
    runtime: 'codex',
    project: 'p-otto',
    line: line('review'),
  }),
  thread('Why is CI slow on main?', 6 * MINUTE, {
    state: 'running',
    worktree: { path: '/samples/ferro', branch: 'main', base: 'abc1234', target: 'main' },
  }),
  thread('Multi-repo projects', 2 * MINUTE, { kind: 'goal', state: 'running' }),
  thread('Rate limit the public API', 30 * MINUTE, {
    project: 'p-web',
    line: line('merge', { pr: pr(151, 'pending') }),
  }),
  thread('Copy fix on pricing page', 7 * MINUTE, {
    state: 'running',
    project: 'p-web',
    line: { ...line('checks'), workflow: 'quickFix' },
  }),
)
const search = thread('Search everywhere', 25 * MINUTE, { kind: 'goal', project: 'p-otto' })
add(search)
{
  const [indexer, indexerTask] = piece(search, 'Index threads and files', {
    state: 'running',
    runtime: 'codex',
    line: line('checks'),
  })
  const [ui, uiTask] = piece(search, 'Search results list', { line: line('done', { pr: pr(129) }) })
  add(indexer, ui)
  tasks.push(
    indexerTask,
    uiTask,
    task(search, 'Keyboard navigation', {
      state: 'approved',
      thread: null,
      blockedBy: [indexerTask.id],
    }),
  )
}

// Done
const unread = thread('Add CSV export', 2 * HOUR, { line: line('done', { pr: pr(138) }) })
add(
  unread,
  thread('Release checklist', 5 * HOUR, {
    line: line('done', { pr: pr(120) }),
    pinnedAt: now - 2 * DAY,
  }),
  thread('Summarize this week’s release notes', 3 * HOUR, { project: 'p-otto' }),
  thread('Tidy the meeting notes', 4 * HOUR, {
    project: 'p-notes',
    worktree: { path: '/samples/notes', branch: '', base: '', target: '' },
  }),
  // Pinned, so they're easy to find while checking how the thread draws things.
  thread('Everything a reply can show', 50 * MINUTE, { pinnedAt: now - 3 * DAY }),
  thread('Every kind of step', 70 * MINUTE, { pinnedAt: now - 3 * DAY }),
)
const billing = thread('Billing v2', 6 * HOUR, { kind: 'goal' })
add(billing)
{
  const [a, aTask] = piece(billing, 'Invoice model', { line: line('done', { pr: pr(101) }) })
  const [b, bTask] = piece(billing, 'Payment webhooks', { line: line('done', { pr: pr(102) }) })
  add(a, b)
  tasks.push(aTask, bTask)
}
for (let index = 0; index < OLD_MERGES; index += 1) {
  add(
    thread(`Older change ${index + 1}`, DAY + index * 7 * HOUR, {
      project: projects[index % projects.length]?.id ?? 'p-ferro',
      line: line('done', { pr: pr(60 + index) }),
    }),
  )
}

// Archived
add(
  thread('Try a canvas renderer', 3 * HOUR, { archivedAt: now - 2 * HOUR }),
  thread('Old onboarding experiment', DAY + 2 * HOUR, {
    archivedAt: now - DAY - HOUR,
    project: 'p-web',
  }),
  thread('Prototype voice input', 12 * DAY, { archivedAt: now - 10 * DAY, project: 'p-otto' }),
)

/** Every sample thread's worktree, enough for links in its messages to open. */
const SAMPLE_FILES = [
  'README.md',
  'src/settings/theme.ts',
  'src/settings/theme-picker.tsx',
  'src/settings/store.ts',
  'src/auth/refresh.ts',
  'src/session.ts',
  'src/api/client.ts',
  SAMPLE_IMAGE_PATH,
]

const SAMPLE_BRANCHES = [
  { name: 'main', remote: false, current: true },
  { name: 'release/2.4', remote: false, current: false },
  { name: 'feat/search', remote: false, current: false },
  { name: 'origin/fix/login-redirect', remote: true, current: false },
]

const SAMPLE_COMMANDS: AgentCommand[] = [
  { name: 'review', description: 'Review a pull request', hint: '[pr]', text: '/review' },
  {
    name: 'security-review',
    description: 'Complete a security review of the pending changes',
    hint: null,
    text: '/security-review',
  },
  {
    name: 'compact',
    description: 'Free up context by summarizing the conversation so far',
    hint: '<optional instructions>',
    text: '/compact',
  },
  { name: 'init', description: 'Write a CLAUDE.md for the codebase', hint: null, text: '/init' },
  {
    name: 'frontend-design',
    description: 'Guidance for distinctive visual design when building UI',
    hint: null,
    text: '/frontend-design',
  },
]

/** Attachments added and not sent yet: samples keep only what the daemon would say of them. */
const staged = new Map<string, Attachment>()
const SAMPLE_ATTACHMENTS = '/Users/you/.ferro/attachments'

const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

const SAMPLE_METHODS = new Set([
  'project.list',
  'project.branches',
  'project.files',
  'project.commands',
  'attachment.add',
  'thread.list',
  'thread.archived',
  'task.list',
  'thread.events',
  'files.list',
  'files.read',
  'thread.rename',
  'thread.setModel',
  'thread.pin',
  'thread.archive',
  'thread.unarchive',
  'thread.delete',
  'turn.interrupt',
  'turn.rewind',
  'goal.interrupt',
  'task.approve',
  'task.start',
  'task.discard',
  'goal.approveAll',
  'turn.send',
  'queue.edit',
  'queue.remove',
  'queue.sendNow',
  'queue.resume',
])

/** Steering is up to the runtime; Antigravity takes messages only between turns. */
const STEERS: Record<Thread['runtime'], boolean> = {
  claude: true,
  codex: true,
  antigravity: false,
}

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

function find(params: unknown): Thread {
  const id = field(params, 'thread') ?? field(params, 'goal')
  const found = threads.find((each) => each.id === id)
  if (!found) throw new Error(`no sample thread ${String(id)}`)
  return found
}

function change(params: unknown, more: Partial<Thread>): Thread {
  const found = find(params)
  Object.assign(found, more, { updatedAt: Date.now() })
  return found
}

/** Whether a method is answered here rather than by ferrod. */
export function isSampleMethod(method: string): boolean {
  return SAMPLE_METHODS.has(method)
}

/** Answers a sample method, in the shape ferrod would. */
export function callSample(method: string, params: unknown): unknown {
  switch (method) {
    case 'project.list':
      return projects
    case 'thread.list':
      markUnread()
      return threads.filter((each) => each.archivedAt === null)
    case 'thread.archived':
      return threads.filter((each) => each.archivedAt !== null)
    case 'task.list':
      return tasks
    case 'thread.events': {
      const after = Number(field(params, 'after') ?? 0)
      return sampleEvents(find(params), now).filter((event) => event.seq > after)
    }
    case 'project.branches':
      return SAMPLE_BRANCHES
    case 'attachment.add': {
      const name = String(field(params, 'name'))
      const id = crypto.randomUUID()
      const attachment = {
        id,
        name,
        path: `${SAMPLE_ATTACHMENTS}/staged/${id}/${name}`,
        size: Buffer.from(String(field(params, 'data')), 'base64').length,
      }
      staged.set(id, attachment)
      return attachment
    }
    case 'project.commands':
      return SAMPLE_COMMANDS
    case 'project.files':
      return SAMPLE_FILES.map((path) => ({ path, status: null }))
    case 'files.list':
      return SAMPLE_FILES.map((path) => ({
        path,
        status: path.startsWith('src/settings/') ? 'modified' : null,
      }))
    case 'files.read': {
      const path = String(field(params, 'path'))
      if (path === SAMPLE_IMAGE_PATH) {
        return {
          type: 'image',
          mime: 'image/svg+xml',
          data: Buffer.from(SAMPLE_IMAGE_SVG).toString('base64'),
        }
      }
      return { type: 'text', text: `// ${path}\nexport {}\n`, truncated: false }
    }
    case 'thread.rename':
      return change(params, { title: String(field(params, 'title')).trim() })
    case 'thread.setModel':
      return change(params, {
        model: String(field(params, 'model')),
        effort: EFFORTS.find((each) => each === field(params, 'effort')) ?? null,
      })
    case 'thread.pin':
      return change(params, {
        pinnedAt: field(params, 'pinned') === true ? Date.now() : null,
      })
    case 'thread.archive':
      return change(params, { archivedAt: Date.now(), pinnedAt: null })
    case 'thread.unarchive':
      return change(params, { archivedAt: null })
    case 'thread.delete': {
      const gone = find(params)
      threads.splice(threads.indexOf(gone), 1)
      return null
    }
    case 'turn.rewind': {
      const event = appendSample(find(params), Date.now(), {
        type: 'turnsRewound',
        from: String(field(params, 'turn')),
      })
      // After the reply, as ferrod's notice follows its answer.
      setTimeout(() => send?.({ method: 'thread.event', params: event }), 0)
      return change(params, { state: 'idle' })
    }
    case 'turn.interrupt':
    case 'goal.interrupt': {
      const stopped = find(params)
      const { queue } = stopped
      // A turn the user started here has no scripted end, so stopping ends it, as ferrod does.
      const started = sampleEvents(stopped, Date.now()).findLast(
        (each) => each.body.type === 'turnStarted',
      )
      const ended = sampleEvents(stopped, Date.now()).some(
        (each) =>
          each.body.type === 'turnEnded' &&
          started?.body.type === 'turnStarted' &&
          each.body.turn === started.body.turn,
      )
      if (started?.body.type === 'turnStarted' && !ended)
        logSample(stopped, {
          type: 'turnEnded',
          turn: started.body.turn,
          status: 'interrupted',
          error: null,
        })
      announce(
        change(params, { state: 'idle', queue: { ...queue, paused: queue.prompts.length > 0 } }),
      )
      return null
    }
    case 'turn.send': {
      const target = find(params)
      const prompt = String(field(params, 'prompt'))
      const mode = field(params, 'mode')
      const ids = field(params, 'attachments')
      // Kept once sent, as ferrod keeps a thread's files for a resend.
      const attachments = (Array.isArray(ids) ? ids : []).flatMap((id) => {
        const kept = staged.get(String(id))
        return kept ? [kept] : []
      })
      if (target.state === 'running' && mode === 'steer') steerSample(target, prompt, attachments)
      else if (target.state === 'running' || mode === 'queue')
        queueSample(target, [
          ...target.queue.prompts,
          { id: crypto.randomUUID(), prompt, attachments },
        ])
      else startSample(target, prompt, attachments)
      return null
    }
    case 'queue.edit': {
      const target = find(params)
      const id = field(params, 'id')
      const prompt = String(field(params, 'prompt'))
      const edited = target.queue.prompts.find((each) => each.id === id)
      if (edited) edited.prompt = prompt
      queueSample(target, target.queue.prompts)
      return null
    }
    case 'queue.remove': {
      const target = find(params)
      queueSample(
        target,
        target.queue.prompts.filter((each) => each.id !== field(params, 'id')),
      )
      return null
    }
    case 'queue.sendNow': {
      const target = find(params)
      const picked = target.queue.prompts.find((each) => each.id === field(params, 'id'))
      if (!picked) return null
      queueSample(
        target,
        target.queue.prompts.filter((each) => each !== picked),
      )
      if (target.state === 'running' && STEERS[target.runtime])
        steerSample(target, picked.prompt, picked.attachments)
      else startSample(target, picked.prompt, picked.attachments)
      return null
    }
    case 'queue.resume': {
      const target = find(params)
      const [next, ...rest] = target.queue.prompts
      queueSample(target, rest, false)
      if (next) startSample(target, next.prompt, next.attachments)
      return null
    }
    default:
      return null
  }
}

let send: ((notice: Notice) => void) | null = null

/** Tells the app a sample thread changed, after the reply as ferrod's notice comes. */
function announce(sample: Thread): void {
  setTimeout(() => send?.({ method: 'thread.updated', params: sample }), 0)
}

function logSample(sample: Thread, body: ThreadEvent['body']): void {
  const event = appendSample(sample, Date.now(), body)
  setTimeout(() => send?.({ method: 'thread.event', params: event }), 0)
}

function queueSample(
  sample: Thread,
  prompts: Thread['queue']['prompts'],
  paused = sample.queue.paused,
): void {
  sample.queue = { prompts, paused: paused && prompts.length > 0 }
  announce(sample)
}

function steerSample(sample: Thread, prompt: string, attachments: Attachment[]): void {
  const turn = sampleEvents(sample, Date.now()).findLast((each) => each.body.type === 'turnStarted')
  if (turn?.body.type === 'turnStarted')
    logSample(sample, { type: 'steered', turn: turn.body.turn, prompt, attachments })
}

/** Starts a turn that runs until stopped: samples have no agent to finish it. */
function startSample(sample: Thread, prompt: string, attachments: Attachment[]): void {
  logSample(sample, {
    type: 'turnStarted',
    turn: crypto.randomUUID(),
    prompt,
    source: 'user',
    attachments,
  })
  sample.state = 'running'
  sample.updatedAt = Date.now()
  announce(sample)
}

/** Where sample notices go, such as the one that marks a thread new. */
export function startSamples(broadcast: (notice: Notice) => void): void {
  send = broadcast
}

/** One finished thread changes after the list loads, so Done shows something new. */
function markUnread(): void {
  setTimeout(() => {
    unread.updatedAt = Date.now()
    send?.({ method: 'thread.updated', params: unread })
  }, UNREAD_AFTER_MS)
}
