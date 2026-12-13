import type {
  AgentCommand,
  Ask,
  Attachment,
  Branch,
  Branches,
  Effort,
  Line,
  Notice,
  Task,
  Thread,
  ThreadEvent,
} from '@ferro/protocol'

import { callSampleAgent, isSampleAgentCall } from './sample-agents'
import { callSampleChanges, isSampleChangesCall } from './sample-changes'
import { appendSample, noteFiledSample, sampleEvents } from './sample-events'
import { readSampleFile, sampleFiles } from './sample-files'
import { FIRST_RUN, projects } from './sample-projects'
import { callSampleTask, isSampleTaskCall, type SampleTasks } from './sample-tasks'

/*
 * Dev only: with FERRO_SAMPLES=1, the window sees these threads instead of ferrod's, one for
 * every case the sidebar draws, and the sidebar's own actions change them in memory. Everything
 * else still goes to ferrod.
 */

const SECOND = 1000
const MINUTE = 60 * SECOND
/** A thread whose worktree is still being set up, printing as it goes. */
const SETTING_UP = 'Export the audit log'
const SETUP_LINES = [
  'Lockfile is up to date, resolution step is skipped',
  'Progress: resolved 1204, reused 1180, downloaded 12, added 0',
  'Progress: resolved 1204, reused 1180, downloaded 24, added 640',
  'Progress: resolved 1204, reused 1180, downloaded 24, added 1204, done',
  '.../node_modules/esbuild postinstall$ node install.js',
  '.../node_modules/electron postinstall$ node install.js',
]
const SETUP_LINE_MS = 900
/** Dev only: FERRO_SAMPLE_NUDGE=<seconds> makes something happen that often, to see notes. */
const NUDGE_SECONDS = Number(process.env.FERRO_SAMPLE_NUDGE ?? 0)
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** A finished thread that changes this long after the list loads shows as new. */
const UNREAD_AFTER_MS = 1500
/** Enough older merges that Done offers "Show N more". */
const OLD_MERGES = 14
/** The gap between neighbouring ranks, as ferrod leaves it. */
const RANK_STEP = 1024

const now = Date.now()
/** Fresh ids each launch, so what the window remembers as seen never matches a new sample. */
const LAUNCH = now.toString(36)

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
    provider: 'claude',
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
    agent: null,
    ...more,
  }
}

/** Each project's last task number, so handles count up as ferrod's do. */
const numbers = new Map<string, number>()

const task = (inProject: string, title: string, more: Partial<Task> = {}): Task => {
  serial += 1
  const number = (numbers.get(inProject) ?? 0) + 1
  numbers.set(inProject, number)
  return {
    id: `t-${LAUNCH}-${serial}`,
    project: inProject,
    number,
    title,
    description: `${title}.`,
    criteria: [],
    priority: 'none',
    parent: null,
    blockedBy: [],
    status: 'todo',
    delegate: 'agent',
    workflow: 'ship',
    provider: 'claude',
    model: null,
    effort: null,
    madeBy: 'you',
    rank: serial * RANK_STEP,
    thread: null,
    source: null,
    agent: null,
    createdAt: now - DAY,
    updatedAt: now - DAY,
    ...more,
  }
}

/** The task that stands for a goal; the Planner's tasks are its children. */
const goalTask = (goal: Thread): Task => {
  const parent = task(goal.project, goal.title, { status: 'started', thread: goal.id })
  tasks.push(parent)
  return parent
}

const child = (parent: Task, title: string, more: Partial<Task> = {}): Task =>
  task(parent.project, title, { parent: parent.id, madeBy: 'planner', ...more })

/** A goal's task thread, listed under its goal rather than on its own. */
const piece = (parent: Task, title: string, more: Partial<Thread>): [Thread, Task] => {
  const started = thread(title, 5 * MINUTE, {
    goal: parent.thread,
    project: parent.project,
    ...more,
  })
  const status = more.line?.stage === 'done' ? 'done' : 'started'
  return [started, child(parent, title, { status, thread: started.id })]
}

const planned = (goal: Thread): Thread => {
  goalTask(goal)
  return goal
}

/** A task the user made whose thread has started. */
const tracked = (started: Thread, more: Partial<Task> = {}): Thread => {
  const status = started.line?.stage === 'done' ? 'done' : 'started'
  tasks.push(task(started.project, started.title, { status, thread: started.id, ...more }))
  return started
}

const approval = (request: string, summary: string, detail: string | null): Ask => ({
  type: 'approval',
  request,
  summary,
  detail,
})
const question = (request: string, prompts: string[], choices: string[] = []): Ask => ({
  type: 'question',
  request,
  prompts,
  choices,
})

const threads: Thread[] = []
const tasks: Task[] = []
const add = (...list: Thread[]) => threads.push(...list)

// Needs you: one row for every reason a thread waits
add(
  thread('Backfill invoice totals', 2 * MINUTE, {
    state: 'needsYou',
    line: line('build'),
    asks: approval('req-1', 'Run the migrations', 'pnpm db:migrate'),
    pinnedAt: now - DAY,
  }),
  thread('Set up the docs site', 5 * MINUTE, {
    state: 'needsYou',
    provider: 'codex',
    project: 'p-web',
    asks: approval('req-docs', 'Install dependencies with pnpm', 'pnpm install'),
  }),
  thread('Add retry to webhook sender', 8 * MINUTE, {
    state: 'needsYou',
    line: line('build'),
    asks: question(
      'req-retry',
      ['Should retries back off exponentially or at a fixed interval?'],
      ['Exponentially', 'Fixed interval'],
    ),
  }),
  thread('Pick a search backend', 11 * MINUTE, {
    state: 'needsYou',
    project: 'p-otto',
    asks: question('req-search', ['Which index?', 'Hosted or local?', 'Index archived threads?']),
  }),
  thread('Write the deploy script', 12 * MINUTE, {
    state: 'needsYou',
    asks: approval('req-deploy', 'Create scripts/deploy.sh', 'scripts/deploy.sh'),
  }),
  thread('Post the release notes', 13 * MINUTE, {
    state: 'needsYou',
    asks: approval('req-slack', 'Post a message to #releases in Slack', null),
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
  tracked(
    thread('Fix token refresh race', 25 * MINUTE, {
      state: 'needsYou',
      project: 'p-otto',
      line: line('merge', { gate: { type: 'merge' }, pr: pr(142) }),
    }),
    { priority: 'high' },
  ),
  thread('Migrate billing to Stripe v2', 40 * MINUTE, {
    state: 'needsYou',
    provider: 'codex',
    line: line('merge', {
      gate: { type: 'stuck', reason: 'The pull request was closed without merging.' },
      pr: pr(139, 'failed'),
    }),
  }),
  thread('Explain the auth flow', HOUR, { state: 'failed', project: 'p-web' }),
  thread(
    'Refactor the session store so reconnecting after sleep never drops unsent drafts or duplicates messages',
    2 * HOUR,
    { state: 'needsYou', asks: question('req-drafts', ['Keep drafts per device?']) },
  ),
)
const proposals = thread('Team billing', 30 * MINUTE, { kind: 'goal', project: 'p-otto' })
add(proposals)
{
  const parent = goalTask(proposals)
  const seats = child(parent, 'Seats on the plan', {
    status: 'triage',
    criteria: ['A plan has a seat count', 'Adding a member past it asks to upgrade'],
  })
  tasks.push(
    seats,
    child(parent, 'Invite flow', { status: 'triage', blockedBy: [seats.id] }),
    child(parent, 'Usage per member', { status: 'triage' }),
  )
}
const onboarding = thread('Onboarding revamp', 20 * MINUTE, { kind: 'goal', project: 'p-web' })
add(onboarding)
{
  const parent = goalTask(onboarding)
  const [waits, waitsTask] = piece(parent, 'Welcome screen copy', {
    state: 'needsYou',
    line: line('build'),
    asks: question('req-tone', ['Friendly or formal?'], ['Friendly', 'Formal']),
  })
  const [runs, runsTask] = piece(parent, 'Invite teammates step', {
    state: 'running',
    line: line('build'),
  })
  const [merged, mergedTask] = piece(parent, 'Track onboarding events', {
    line: line('done', { pr: pr(131) }),
  })
  waits.agent = 'Copywriter'
  waitsTask.agent = 'Copywriter'
  add(waits, runs, merged)
  tasks.push(
    waitsTask,
    runsTask,
    mergedTask,
    child(parent, 'Empty states for new teams', { status: 'triage', agent: 'Copywriter' }),
  )
}

// Working
add(
  tracked(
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
    { priority: 'medium' },
  ),
  tracked(
    thread('Speed up cold start', 9 * MINUTE, {
      state: 'running',
      provider: 'codex',
      project: 'p-otto',
      line: line('review'),
    }),
  ),
  thread('Why is CI slow on main?', 6 * MINUTE, {
    state: 'running',
    worktree: { path: '/samples/ferro', branch: 'main', base: 'abc1234', target: 'main' },
  }),
  planned(thread('Multi-repo projects', 2 * MINUTE, { kind: 'goal', state: 'running' })),
  tracked(
    thread('Rate limit the public API', 30 * MINUTE, {
      project: 'p-web',
      line: line('merge', { pr: pr(151, 'pending') }),
    }),
    { priority: 'urgent' },
  ),
  thread('Copy fix on pricing page', 7 * MINUTE, {
    state: 'running',
    project: 'p-web',
    line: { ...line('checks'), workflow: 'quickFix' },
  }),
  thread(SETTING_UP, 40 * SECOND, { state: 'running', line: line('build') }),
)
// Tasks: ones no agent has started yet
{
  const darkMode = tasks.find((each) => each.title === 'Dark mode for settings')
  tasks.push(
    task('p-ferro', 'Retry a failed check once before stopping', {
      priority: 'high',
      description:
        'When a check fails, run it once more before the line stops, so a flaky test does not need the user.',
      criteria: ['A check that fails then passes lets the line go on', 'A second failure stops it'],
      blockedBy: darkMode ? [darkMode.id] : [],
    }),
    task('p-ferro', 'Keyboard shortcut cheat sheet', { priority: 'medium', delegate: 'you' }),
    task('p-ferro', 'Audit the theme tokens', { workflow: 'quickFix' }),
    task('p-ferro', 'Offline mode for the daemon', { status: 'backlog', priority: 'low' }),
    task('p-ferro', 'Export a thread as Markdown', { status: 'backlog' }),
    task('p-ferro', 'Drop the old GPUI notes', { status: 'canceled' }),
  )
}
// What the token-race agent filed while it worked, waiting in Triage
{
  const source = tasks.find((each) => each.title === 'Fix token refresh race')
  const followUp = task('p-otto', 'Back off when the session timer’s refresh fails', {
    status: 'triage',
    madeBy: 'agent',
    source: source?.id ?? null,
    description:
      'src/session.ts:42 retries a failed refresh every second with no backoff, which hammers the auth server while it is down. Retry with exponential backoff, capped at a minute.',
    criteria: [
      'A failed refresh waits longer before each retry',
      'Retries stop growing at a minute',
    ],
  })
  tasks.push(followUp)
  noteFiledSample(`OTT-${source?.number}`, `OTT-${followUp.number}`)
}
const search = thread('Search everywhere', 25 * MINUTE, { kind: 'goal', project: 'p-otto' })
add(search)
{
  const parent = goalTask(search)
  const [indexer, indexerTask] = piece(parent, 'Index threads and files', {
    state: 'running',
    provider: 'codex',
    line: line('checks'),
  })
  const [ui, uiTask] = piece(parent, 'Search results list', { line: line('done', { pr: pr(129) }) })
  add(indexer, ui)
  tasks.push(
    indexerTask,
    uiTask,
    child(parent, 'Keyboard navigation', { blockedBy: [indexerTask.id], priority: 'medium' }),
  )
}

// Done
const unread = tracked(thread('Add CSV export', 2 * HOUR, { line: line('done', { pr: pr(138) }) }))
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
  const parent = goalTask(billing)
  parent.status = 'done'
  const [a, aTask] = piece(parent, 'Invoice model', { line: line('done', { pr: pr(101) }) })
  const [b, bTask] = piece(parent, 'Payment webhooks', { line: line('done', { pr: pr(102) }) })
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

/** A sample branch as git would list it, counted against `main`. */
const sampleBranch = (name: string, age: number, more: Partial<Branch> = {}): Branch => ({
  name,
  remote: name.startsWith('origin/'),
  current: false,
  committedAt: now - age,
  ahead: 0,
  behind: 0,
  behindRemote: null,
  thread: null,
  ...more,
})

/** The sample project's branches: `main` a little behind origin, so its warning shows. */
const sampleBranches = (fetchedAt: number): Branches => ({
  branches: [
    sampleBranch('main', 12 * MINUTE, { current: true, behindRemote: 3 }),
    sampleBranch('feat/billing-export', 2 * HOUR, { ahead: 4, behind: 1 }),
    sampleBranch('fix/session-timeout', 26 * HOUR, { ahead: 2, behind: 6 }),
    ...threads
      .filter((each) => each.archivedAt === null && each.state !== 'idle')
      .slice(0, 3)
      .map((each) =>
        sampleBranch(each.worktree.branch, now - each.updatedAt, { ahead: 2, thread: each.id }),
      ),
    sampleBranch('release/2.4', 4 * DAY, { behind: 22 }),
    sampleBranch('origin/feat/ai-search', 6 * DAY, { ahead: 12, behind: 30 }),
    sampleBranch('origin/hotfix/csp', 14 * DAY, { ahead: 1, behind: 55 }),
  ],
  fetchedAt,
})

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
  'request.answer',
  'thread.skipSetup',
  'turn.interrupt',
  'turn.rewind',
  'goal.interrupt',
  'turn.send',
  'queue.edit',
  'queue.remove',
  'queue.sendNow',
  'queue.resume',
])

/** Steering is up to the provider; Antigravity takes messages only between turns. */
const STEERS: Record<Thread['provider'], boolean> = {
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

/** Whether `id` names one of the sample threads, which ferrod doesn't know. */
export function isSampleThread(id: unknown): boolean {
  return threads.some((each) => each.id === id)
}

/** A sample thread's title, which picks what its dev server runs. */
export function sampleThreadTitle(id: string): string | undefined {
  return threads.find((each) => each.id === id)?.title
}

/** Whether a method is answered here rather than by ferrod. */
export function isSampleMethod(method: string): boolean {
  return (
    SAMPLE_METHODS.has(method) ||
    isSampleChangesCall(method) ||
    isSampleTaskCall(method) ||
    isSampleAgentCall(method)
  )
}

/** Answers a sample method, in the shape ferrod would. */
export function callSample(method: string, params: unknown): unknown {
  if (isSampleChangesCall(method)) return callSampleChanges(find(params).title, method, params)
  if (isSampleTaskCall(method)) return callSampleTask(sampleTasks, method, params)
  if (isSampleAgentCall(method)) return callSampleAgent(method, params)
  switch (method) {
    case 'thread.list':
      if (FIRST_RUN) return []
      markUnread()
      return threads.filter((each) => each.archivedAt === null)
    case 'thread.archived':
      return FIRST_RUN ? [] : threads.filter((each) => each.archivedAt !== null)
    case 'task.list':
      return FIRST_RUN ? [] : tasks
    case 'thread.events': {
      const after = Number(field(params, 'after') ?? 0)
      return sampleEvents(find(params), now).filter((event) => event.seq > after)
    }
    case 'project.branches':
      return sampleBranches(now - 5 * MINUTE)
    case 'project.fetch':
      return sampleBranches(Date.now())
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
      return sampleFiles().map(({ path }) => ({ path, status: null }))
    case 'files.list':
      return sampleFiles()
    case 'files.read':
      return readSampleFile(String(field(params, 'path')))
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
    case 'request.answer': {
      const answered = change(params, { state: 'running', asks: null })
      announce(answered)
      return null
    }
    case 'thread.skipSetup': {
      const skipped = find(params)
      const started = sampleEvents(skipped, Date.now()).findLast(
        (each) => each.body.type === 'setupStarted',
      )
      if (started?.body.type === 'setupStarted') {
        logSample(skipped, { type: 'setupSkipped', command: started.body.command })
        startSample(skipped, skipped.title, [])
      }
      return null
    }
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
      if (target.state === 'running' && STEERS[target.provider])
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

const sampleTasks: SampleTasks = {
  tasks,
  notify: (notice) => send?.(notice),
  start: (picked) => {
    const goal = tasks.find((each) => each.id === picked.parent)?.thread ?? null
    const started = thread(picked.title, 0, {
      project: picked.project,
      goal,
      state: 'running',
      line: { ...line('build'), workflow: picked.workflow },
    })
    add(started)
    announce(started)
    return started.id
  },
}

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
  printSetup()
  if (NUDGE_SECONDS > 0) setInterval(nudge, NUDGE_SECONDS * SECOND)
}

/** The setting-up thread prints a line now and then until its setup is skipped. */
function printSetup(): void {
  const setting = threads.find((each) => each.title === SETTING_UP)
  let index = 0
  const timer = setInterval(() => {
    const done = setting && sampleEvents(setting, Date.now()).at(-1)?.body.type !== 'setupStarted'
    if (!setting || done) {
      clearInterval(timer)
      return
    }
    const printed = SETUP_LINES[index % SETUP_LINES.length] ?? ''
    index += 1
    send?.({ method: 'setup.output', params: { thread: setting.id, line: printed } })
  }, SETUP_LINE_MS)
}

let nudges = 0

/** Something worth a note: a thread asks, the budget nears its cap, or a thread finishes. */
function nudge(): void {
  nudges += 1
  const running = threads.filter((each) => each.state === 'running' && each.title !== SETTING_UP)
  const picked = running[nudges % Math.max(1, running.length)]
  switch (nudges % 3) {
    case 1:
      if (picked)
        announce(
          change(
            { thread: picked.id },
            {
              state: 'needsYou',
              asks: approval(`req-nudge-${nudges}`, 'Run the benchmarks', 'pnpm bench --runs 5'),
            },
          ),
        )
      return
    case 2:
      send?.({ method: 'budget.warned', params: { thread: null, percent: 82 } })
      return
    default:
      if (picked) announce(change({ thread: picked.id }, { state: 'idle' }))
  }
}

/** One finished thread changes after the list loads, so Done shows something new. */
function markUnread(): void {
  setTimeout(() => {
    unread.updatedAt = Date.now()
    send?.({ method: 'thread.updated', params: unread })
  }, UNREAD_AFTER_MS)
}
