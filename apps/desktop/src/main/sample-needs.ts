import type { Item, RequestKind, Thread, ThreadEvent } from '@ferro/protocol'

import { id, Log, MINUTE, read, run, say, search, SECOND, think, tool } from './sample-log'

/* Dev only: a log for each reason a sample thread waits on the user (see samples.ts). */

const asks = (kind: RequestKind): Item => ({
  id: id(),
  status: 'running',
  kind: { type: 'request', id: id(), kind, answer: null },
})

const passed = (name: string, command: string, durationMs: number) => ({
  name,
  command,
  passed: true,
  durationMs,
  output: '',
})

function installApproval(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 6 * MINUTE)
    .turn('Set up a docs site with Astro Starlight under docs/')
    .item(read(root, 'package.json'))
    .item(
      tool({ type: 'edit', added: 14, removed: 0 }, `${root}/docs/astro.config.mjs`, {
        path: `${root}/docs/astro.config.mjs`,
        diff: `--- /dev/null
+++ b/docs/astro.config.mjs
@@ -0,0 +1,14 @@
+import { defineConfig } from 'astro/config'
+import starlight from '@astrojs/starlight'
+
+export default defineConfig({
+  integrations: [
+    starlight({
+      title: 'Acme Docs',
+      sidebar: [
+        { label: 'Guides', autogenerate: { directory: 'guides' } },
+        { label: 'Reference', autogenerate: { directory: 'reference' } },
+      ],
+    }),
+  ],
+})`,
      }),
    )
    .item(say('The config is in place. Starlight and Astro need installing before I can build it.'))
    .item(
      asks({
        type: 'approval',
        tool: { type: 'command' },
        summary: 'Install dependencies with pnpm',
        detail: 'pnpm add -D astro @astrojs/starlight',
      }),
    ).events
}

function editApproval(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 4 * MINUTE)
    .turn('Write a deploy script that builds, tags and pushes the image')
    .item(read(root, 'Dockerfile'))
    .item(read(root, '.github/workflows/release.yml'))
    .item(
      asks({
        type: 'approval',
        tool: { type: 'edit', added: 22, removed: 0 },
        summary: 'Create scripts/deploy.sh',
        detail: `${root}/scripts/deploy.sh`,
      }),
    ).events
}

function mcpApproval(thread: Thread, now: number): ThreadEvent[] {
  return new Log(thread.id, now - 7 * MINUTE)
    .turn('Post this week’s release notes to #releases')
    .item(
      run(
        'git log --since=1.week --oneline',
        'a1b2c3d fix: token refresh race\n9f8e7d6 feat: dark mode',
        0,
        700,
      ),
    )
    .item(say('Drafted the post. It goes to **#releases**, which 214 people follow.'))
    .item(
      asks({
        type: 'approval',
        tool: { type: 'mcp' },
        summary: 'Post a message to #releases in Slack',
        detail: 'slack · post_message',
      }),
    ).events
}

function retryQuestion(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 9 * MINUTE)
    .turn('Add retries to the webhook sender')
    .item(read(root, 'src/webhooks/sender.ts'))
    .item(search('fetch\\(.*webhook'))
    .item(
      asks({
        type: 'question',
        questions: [
          {
            header: 'Backoff',
            prompt: 'Should retries back off exponentially or at a fixed interval?',
            multiple: false,
            options: [
              {
                label: 'Exponential',
                description: '1s, 2s, 4s… up to 5 tries. Kind to a struggling receiver.',
                preview: null,
              },
              {
                label: 'Fixed',
                description: 'Every 30s, 5 tries. Easier to reason about.',
                preview: null,
              },
            ],
          },
        ],
      }),
    ).events
}

const SEARCH_PREVIEW = `const results = await index.search(query, {
  limit: 20,
  filter: { archived: false },
})`

function searchQuestions(thread: Thread, now: number): ThreadEvent[] {
  return new Log(thread.id, now - 12 * MINUTE)
    .turn('Pick a search backend for threads and messages')
    .item(
      think('Three choices shape this: the engine, where it runs, and what it indexes.'),
      4 * SECOND,
    )
    .item(
      asks({
        type: 'question',
        questions: [
          {
            header: 'Engine',
            prompt: 'Which index?',
            multiple: false,
            options: [
              { label: 'SQLite FTS5', description: 'Built in, no new service.', preview: null },
              {
                label: 'Tantivy',
                description: 'Faster ranking, a Rust crate.',
                preview: SEARCH_PREVIEW,
              },
              {
                label: 'Meilisearch',
                description: 'Typo tolerance out of the box.',
                preview: null,
              },
            ],
          },
          {
            header: 'Where',
            prompt: 'Hosted or local?',
            multiple: false,
            options: [
              { label: 'Local', description: 'Stays on this machine.', preview: null },
              { label: 'Hosted', description: 'Shared across devices.', preview: null },
            ],
          },
          {
            header: 'Scope',
            prompt: 'What should it index?',
            multiple: true,
            options: [
              { label: 'Messages', description: null, preview: null },
              { label: 'Tool output', description: null, preview: null },
              { label: 'Archived threads', description: null, preview: null },
            ],
          },
        ],
      }),
    ).events
}

const PLAN = `## Split the settings store

1. Move theme state into \`src/settings/theme-store.ts\`.
2. Move shortcuts into \`src/settings/keys-store.ts\`.
3. Keep \`useSettings\` as a thin facade so callers don't change.
4. Add a migration for the persisted shape (v3 → v4).

| Store | Keys | Persisted |
| --- | --- | --- |
| theme | 3 | yes |
| keys | 41 | yes |
| session | 6 | no |

Risks: the persisted shape changes, so a downgrade loses custom shortcuts.`

function planReview(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 15 * MINUTE)
    .turn('Split the settings store; it has grown too big')
    .item(read(root, 'src/settings/store.ts'))
    .item(search('useSettings\\('))
    .item(asks({ type: 'planReview', markdown: PLAN })).events
}

function readyToShip(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 20 * MINUTE)
    .turn('Add a dark theme to the editor')
    .item(read(root, 'src/editor/theme.ts'))
    .item(
      tool({ type: 'edit', added: 38, removed: 4 }, `${root}/src/editor/theme.ts`, {
        path: `${root}/src/editor/theme.ts`,
      }),
    )
    .item(say('The editor now has a dark theme that follows the app’s choice.'))
    .end('completed', { model: 'claude-sonnet-5-5', costMicros: 310_000 })
    .note({
      type: 'checksRan',
      round: 0,
      results: [
        passed('test', 'pnpm test', 12_400),
        passed('lint', 'pnpm lint', 2900),
        passed('types', 'pnpm typecheck', 6100),
      ],
    })
    .note({
      type: 'reviewed',
      verdict: {
        approved: true,
        summary: 'Reviewed: looks good.',
        notes: ['Token colours come from the theme, so they follow later palette changes.'],
      },
    }).events
}

function stuckAfterCi(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 45 * MINUTE)
    .turn('Migrate billing to Stripe API v2')
    .item(read(root, 'src/billing/stripe.ts'))
    .item(
      tool({ type: 'edit', added: 120, removed: 96 }, `${root}/src/billing/stripe.ts`, {
        path: `${root}/src/billing/stripe.ts`,
      }),
    )
    .item(say('Moved every call to the v2 client and kept the webhook signatures.'))
    .end('completed', { model: 'gpt-5.5-codex', costMicros: 880_000 })
    .note({
      type: 'checksRan',
      round: 0,
      results: [passed('test', 'pnpm test', 18_200)],
    })
    .note({
      type: 'reviewed',
      verdict: { approved: true, summary: 'Reviewed: looks good.', notes: [] },
    })
    .note({
      type: 'shipped',
      commit: 'e4f5a6b',
      pr: { number: 139, url: 'https://example.com/pull/139', head: 'e4f5a6b', ci: 'failed' },
    })
    .note({
      type: 'ciFinished',
      head: 'e4f5a6b',
      checks: [
        { name: 'build', passed: true, url: 'https://example.com/ci/1' },
        { name: 'e2e', passed: false, url: 'https://example.com/ci/2' },
      ],
    })
    .note({ type: 'lineStopped', reason: 'The pull request was closed without merging.' }).events
}

function draftsQuestion(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  return new Log(thread.id, now - 2 * 60 * MINUTE)
    .turn(
      'Refactor the session store so reconnecting after sleep never drops unsent drafts or duplicates messages',
    )
    .item(read(root, 'src/session.ts'))
    .item(say('Drafts live in memory today, so a reload loses them.'))
    .item(
      asks({
        type: 'question',
        questions: [
          {
            header: null,
            prompt: 'Keep drafts per device?',
            multiple: false,
            options: [
              {
                label: 'Per device',
                description: 'Each machine has its own draft.',
                preview: null,
              },
              { label: 'Synced', description: 'The latest draft follows you.', preview: null },
            ],
          },
        ],
      }),
    ).events
}

/** Logs by sample thread title. */
export const NEEDS_LOGS: Record<string, (thread: Thread, now: number) => ThreadEvent[]> = {
  'Set up the docs site': installApproval,
  'Write the deploy script': editApproval,
  'Post the release notes': mcpApproval,
  'Add retry to webhook sender': retryQuestion,
  'Pick a search backend': searchQuestions,
  'Split the settings store': planReview,
  'Dark mode for the editor': readyToShip,
  'Migrate billing to Stripe v2': stuckAfterCi,
  'Refactor the session store so reconnecting after sleep never drops unsent drafts or duplicates messages':
    draftsQuestion,
}
