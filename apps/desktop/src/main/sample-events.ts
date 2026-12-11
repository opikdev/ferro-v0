import type { Thread, ThreadEvent } from '@ferro/protocol'

import { DAY, id, Log, MINUTE, read, run, say, search, SECOND, think, tool } from './sample-log'
import { NEEDS_LOGS } from './sample-needs'
import { SHOWCASE_LOGS } from './sample-showcase'

/*
 * Dev only: the logs behind the sample threads (see samples.ts), one for every case the
 * transcript draws: steps of each kind, output and diffs, helpers, plans, questions, stops and
 * errors, a running turn, and a thread long enough to scroll across days.
 */

const THEME_DIFF = `--- a/src/settings/theme.ts
+++ b/src/settings/theme.ts
@@ -12,7 +12,11 @@ export function applyTheme(choice: Theme) {
   const root = document.documentElement
-  root.dataset.theme = choice
+  const resolved = choice === 'system' ? systemTheme() : choice
+  root.dataset.theme = resolved
+  root.style.colorScheme = resolved
+  localStorage.setItem(THEME_KEY, choice)
 }

-export const THEMES = ['light', 'dark'] as const
+export const THEMES = ['light', 'dark', 'system'] as const`

const TEST_OUTPUT = ` \u001b[32m✓\u001b[0m src/settings/theme.test.ts (6 tests) 41ms
 \u001b[32m✓\u001b[0m src/settings/store.test.ts (12 tests) 63ms

 Test Files  \u001b[32m2 passed\u001b[0m (2)
      Tests  \u001b[32m18 passed\u001b[0m (18)
   Duration  1.42s`

const FAILED_OUTPUT = ` \u001b[31m×\u001b[0m src/auth/refresh.test.ts > refreshes once when two requests expire together
   \u001b[31mAssertionError: expected 2 calls to equal 1\u001b[0m
   ❯ src/auth/refresh.test.ts:48:24

 Test Files  \u001b[31m1 failed\u001b[0m | 4 passed (5)
      Tests  \u001b[31m1 failed\u001b[0m | 37 passed (38)`

const ANSWER = `Dark mode now follows the system by default, and the choice sticks across restarts.

- \`applyTheme\` resolves **system** to light or dark and sets \`color-scheme\`, so form controls match.
- The picker in \`src/settings/theme-picker.tsx\` gained a third option.

\`\`\`ts
export function systemTheme(): 'light' | 'dark' {
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
\`\`\`

Tests pass (18). One thing to decide: should the app switch live when the system flips at sunset, or only on launch?`

function darkMode(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  const log = new Log(thread.id, now - DAY - 3 * MINUTE)
  log
    .turn('Add a dark mode to settings that follows the system unless the user picks one')
    .item(
      think(
        'The theme lives in src/settings/theme.ts. I should check how the picker stores the choice before touching it.',
      ),
      4 * SECOND,
    )
    .item(read(root, 'src/settings/theme.ts'))
    .item(read(root, 'src/settings/theme-picker.tsx'))
    .item(search('THEME_KEY'))
    .item(read(root, 'src/settings/store.ts'))
    .item(
      tool({ type: 'edit', added: 4, removed: 2 }, `${root}/src/settings/theme.ts`, {
        diff: THEME_DIFF,
        path: `${root}/src/settings/theme.ts`,
      }),
      3 * SECOND,
    )
    .item(
      tool({ type: 'edit', added: 9, removed: 1 }, `${root}/src/settings/theme-picker.tsx`),
      2 * SECOND,
    )
    .item(run('pnpm test src/settings', TEST_OUTPUT, 0, 4200), 5 * SECOND)
    .item(say(ANSWER))
    .end('completed', { model: 'claude-opus-5-5', costMicros: 41_000 })
  // Today: still working on the follow-up.
  log
    .turn('Switch live when the system changes, and add a test for it', 'user', DAY - MINUTE)
    .item(think('I can listen to the media query change event.'), 3 * SECOND)
    .item(read(root, 'src/settings/theme.ts'))
    .item(tool({ type: 'edit', added: 7, removed: 0 }, `${root}/src/settings/theme.ts`))
    .item(tool({ type: 'command' }, 'pnpm test src/settings --watch=false', {}, 'running'))
  return log.events
}

const PLAN_A = [
  { text: 'Reproduce the double refresh', status: 'active' as const },
  { text: 'Share one refresh between callers', status: 'pending' as const },
  { text: 'Add a regression test', status: 'pending' as const },
]
const PLAN_B = [
  { text: 'Reproduce the double refresh', status: 'done' as const },
  { text: 'Share one refresh between callers', status: 'done' as const },
  { text: 'Add a regression test', status: 'active' as const },
]

const HELPER_REPORT = `Found **2** places that refresh tokens:

1. \`src/auth/refresh.ts\` — \`refreshToken()\` is called directly by the fetch wrapper.
2. \`src/session.ts:42\` — the session timer calls it too, without checking if one is already in flight.

Neither shares a promise, which explains the double call.`

/** The token-race task and the follow-up its agent filed, by handle, as samples.ts numbers them. */
const handles = { own: '', filed: '' }

export function noteFiledSample(own: string, filed: string) {
  Object.assign(handles, { own, filed })
}

function tokenRace(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  const helper = id()
  const log = new Log(thread.id, now - 40 * MINUTE)
  log
    .turn('Two tabs sometimes both refresh the token and one gets logged out. Fix the race.')
    .item(
      tool({ type: 'mcp' }, 'board_task', {
        server: 'ferro',
        output: `${handles.own} · in progress · high · Fix token refresh race`,
      }),
    )
    .item({ id: 'plan', status: 'done', kind: { type: 'plan', steps: PLAN_A } })
    .item({
      id: helper,
      status: 'running',
      kind: {
        type: 'tool',
        kind: { type: 'agent', steps: 0 },
        target: 'Find every caller of refreshToken',
      },
    })
    .item({
      id: id(),
      status: 'done',
      kind: {
        type: 'tool',
        kind: { type: 'command' },
        target: 'rg -n refreshToken src',
        parent: helper,
        exitCode: 0,
        output:
          'src/auth/refresh.ts:17:export async function refreshToken()\nsrc/session.ts:42:    await refreshToken()',
      },
    })
    .item({
      id: id(),
      status: 'done',
      kind: {
        type: 'tool',
        kind: { type: 'read' },
        target: `${root}/src/session.ts`,
        parent: helper,
      },
    })
    .item(
      {
        id: helper,
        status: 'done',
        kind: {
          type: 'tool',
          kind: { type: 'agent', steps: 2 },
          target: 'Find every caller of refreshToken',
          report: HELPER_REPORT,
          model: 'Haiku 5.5',
          durationMs: 38_000,
        },
      },
      30 * SECOND,
    )
    .item(run('pnpm test src/auth', FAILED_OUTPUT, 1, 6100), 7 * SECOND)
    .item(tool({ type: 'edit', added: 14, removed: 6 }, `${root}/src/auth/refresh.ts`))
    .item(
      tool({ type: 'mcp' }, 'search_issues', {
        server: 'github',
        output: '#311 Logged out after waking laptop (open)',
      }),
    )
    .item(
      tool({ type: 'web' }, 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API', {
        output:
          'The Web Locks API allows scripts running in one tab or worker to asynchronously acquire a lock…',
      }),
    )
    .item({ id: 'plan', status: 'done', kind: { type: 'plan', steps: PLAN_B } })
    .item(run('pnpm test src/auth', TEST_OUTPUT.replace('18 passed', '38 passed'), 0, 5900))
    .item(
      tool({ type: 'mcp' }, 'board_search', {
        server: 'ferro',
        output: 'No task matches.',
      }),
    )
    .item(
      tool({ type: 'mcp' }, 'board_file', {
        server: 'ferro',
        output: `Filed ${handles.filed} in Triage, where the user accepts or deletes it.`,
      }),
    )
    .item(
      say(
        'Fixed. Refreshes now share one promise across callers, and a Web Lock keeps two tabs from refreshing at once. The new test fails on the old code and passes now. The session timer also retries without backoff; I filed that as a follow-up rather than widen this change.',
      ),
    )
    .end('completed', { model: 'claude-opus-5-5', costMicros: 1_240_000 })
    .note({
      type: 'checksRan',
      round: 0,
      results: [
        { name: 'test', command: 'pnpm test', passed: true, durationMs: 14_200, output: '' },
        { name: 'lint', command: 'pnpm lint', passed: true, durationMs: 3100, output: '' },
      ],
    })
  return log.events
}

const LONG_ERROR = `Claude Code exited with status 1.
Error: request failed: 529 overloaded_error
    at Client.request (cli.js:4412:19)
    at async runTurn (cli.js:9921:7)
    at async main (cli.js:10204:3)
Retrying did not help after 3 attempts.
The service may be busy; try again in a few minutes.
Details were written to ~/.claude/logs/2026-12-10.log`

function failed(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - HOUR_AGO)
    .turn('Explain how the auth flow works, from login to refresh')
    .item(read(root, 'src/auth/login.ts'))
    .item(tool({ type: 'read' }, `${root}/src/auth/missing.ts`, {}, 'failed'))
    .end('failed', {}, LONG_ERROR).events
}
const HOUR_AGO = 60 * MINUTE

function waitingApproval(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 3 * MINUTE)
    .turn('Backfill the invoice totals for last quarter')
    .item(read(root, 'db/migrations/0042_invoice_totals.sql'))
    .item(say('The migration is ready. It needs to run against your local database.'))
    .item({
      id: id(),
      status: 'running',
      kind: {
        type: 'request',
        id: 'req-1',
        kind: {
          type: 'approval',
          tool: { type: 'command' },
          summary: 'Run the migrations',
          detail: 'pnpm db:migrate',
        },
        answer: null,
      },
    }).events
}

function settingUp(thread: Thread, now: number): ThreadEvent[] {
  return [
    {
      thread: thread.id,
      seq: 1,
      at: now - 40 * SECOND,
      body: { type: 'setupStarted', command: 'pnpm install --frozen-lockfile' },
    },
  ]
}

function helperRunning(thread: Thread, now: number): ThreadEvent[] {
  const helper = id()
  return new Log(thread.id, now - 4 * MINUTE)
    .turn('Why is CI slow on main? Look at the last 20 runs.')
    .item(
      think('I should split this: one helper reads the CI logs while I look at the workflow file.'),
      5 * SECOND,
    )
    .item({
      id: helper,
      status: 'running',
      kind: {
        type: 'tool',
        kind: { type: 'agent', steps: 0 },
        target: 'Read the last 20 CI runs and time each step',
      },
    })
    .item({
      id: id(),
      status: 'done',
      kind: {
        type: 'tool',
        kind: { type: 'command' },
        target: 'gh run list --limit 20',
        parent: helper,
        exitCode: 0,
        output: 'completed success main 14m2s\ncompleted success main 13m48s',
      },
    })
    .item({
      id: id(),
      status: 'running',
      kind: {
        type: 'tool',
        kind: { type: 'command' },
        target: 'gh run view 9912 --log',
        parent: helper,
      },
    }).events
}

function stopped(thread: Thread, now: number): ThreadEvent[] {
  return new Log(thread.id, now - 3 * 60 * MINUTE)
    .setupWaits('bun install && bun run db:migrate')
    .turn('Summarize this week’s release notes into one paragraph for the changelog')
    .item(
      run(
        'git log --since=1.week --oneline',
        'a1b2c3d fix: token refresh race\n9f8e7d6 feat: dark mode\n…',
        0,
        900,
      ),
    )
    .item({
      id: id(),
      status: 'denied',
      kind: {
        type: 'tool',
        kind: { type: 'command' },
        target: 'curl https://api.example.com/releases',
      },
    })
    .item({
      id: id(),
      status: 'interrupted',
      kind: { type: 'tool', kind: { type: 'command' }, target: 'sleep 90' },
    })
    .end('interrupted', {}).events
}

/** Thirty turns across three days, to scroll and to see day separators. */
function long(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  const log = new Log(thread.id, now - 3 * DAY)
  for (let index = 1; index <= 30; index += 1) {
    log
      .turn(
        `Checklist item ${index}: check the release step and fix what's off`,
        'user',
        index % 10 === 1 ? DAY / 2 : 2 * MINUTE,
      )
      .item(read(root, `docs/release/step-${index}.md`))
      .item(run(`pnpm release:check ${index}`, `step ${index}: ok`, 0, 1200))
      .item(
        say(
          `Step ${index} checks out. ${index % 3 === 0 ? 'I also fixed a stale link in the notes.' : 'Nothing to change.'}`,
        ),
      )
      .end('completed', { model: 'claude-sonnet-5-5', costMicros: 6000 + index * 900 })
  }
  return log.events
}

const LOGS: Record<string, (thread: Thread, now: number) => ThreadEvent[]> = {
  'Dark mode for settings': darkMode,
  'Fix token refresh race': tokenRace,
  'Explain the auth flow': failed,
  'Backfill invoice totals': waitingApproval,
  'Why is CI slow on main?': helperRunning,
  'Summarize this week’s release notes': stopped,
  'Release checklist': long,
  'Export the audit log': settingUp,
}

const ALL_LOGS = { ...LOGS, ...NEEDS_LOGS, ...SHOWCASE_LOGS }

const cache = new Map<string, ThreadEvent[]>()

/** Adds an event to a sample thread's log, as ferrod would append it. */
export function appendSample(thread: Thread, at: number, body: ThreadEvent['body']): ThreadEvent {
  const events = sampleEvents(thread, at)
  const event: ThreadEvent = { thread: thread.id, seq: events.length + 1, at, body }
  events.push(event)
  return event
}

/** A sample thread's log, made once per launch; empty for threads without one. */
export function sampleEvents(thread: Thread, now: number): ThreadEvent[] {
  const known = cache.get(thread.id)
  if (known) return known
  const events = ALL_LOGS[thread.title]?.(thread, now) ?? []
  cache.set(thread.id, events)
  return events
}
