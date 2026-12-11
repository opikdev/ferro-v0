import type { Item, Thread, ThreadEvent } from '@ferro/protocol'

import { id, Log, MINUTE, read, run, say, search, SECOND, think, tool } from './sample-log'

/* Dev only: two threads that show everything a reply can render and every kind of step. */

/** A worktree image the showcase points at; samples.ts serves it from `files.read`. */
export const SAMPLE_IMAGE_PATH = 'docs/dark-mode.svg'

export const SAMPLE_IMAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">
<rect width="480" height="270" rx="14" fill="#151514"/>
<rect x="16" y="16" width="120" height="238" rx="10" fill="#1b1b1a"/>
<rect x="28" y="32" width="80" height="10" rx="5" fill="#a2a39d"/>
<rect x="28" y="56" width="96" height="10" rx="5" fill="#2a2a28"/>
<rect x="28" y="80" width="70" height="10" rx="5" fill="#2a2a28"/>
<rect x="152" y="16" width="312" height="238" rx="10" fill="#1b1b1a"/>
<text x="172" y="52" fill="#ededea" font-family="sans-serif" font-size="16">Appearance</text>
<rect x="172" y="72" width="88" height="56" rx="8" fill="#ededea"/>
<rect x="272" y="72" width="88" height="56" rx="8" fill="#0c0c0b" stroke="#c3ee70" stroke-width="2"/>
<rect x="372" y="72" width="72" height="56" rx="8" fill="#6c6d68"/>
<text x="172" y="150" fill="#a2a39d" font-family="sans-serif" font-size="12">Light</text>
<text x="272" y="150" fill="#c3ee70" font-family="sans-serif" font-size="12">Dark</text>
<text x="372" y="150" fill="#a2a39d" font-family="sans-serif" font-size="12">System</text>
</svg>`

const BADGE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="28"><rect width="120" height="28" rx="6" fill="#c3ee70"/><text x="60" y="19" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#11160b">tests passing</text></svg>',
)}`

const TEXT_REPLY = `# Release 2.4 summary

Here's everything that changed, **grouped by area**. Read *Breaking* first; ~~the old CLI flag~~ is gone.

## Highlights

- Dark mode follows the system, see \`src/settings/theme.ts\`
- Token refresh no longer races across tabs
  - one promise per refresh
  - a Web Lock across tabs
- Exports are 3× faster

1. Update the config
2. Run \`pnpm db:migrate\`
3. Restart the worker

### Checklist

- [x] Changelog written
- [x] Migration tested on staging
- [ ] Docs updated

> **Breaking:** \`--legacy-auth\` was removed. Use \`--auth=session\` instead.

| Area | Change | Risk |
| --- | --- | --- |
| Settings | Dark mode follows the system | Low |
| Auth | One refresh at a time | Medium |
| Exports | Streamed CSV | Low |

---

\`\`\`ts
export function applyTheme(choice: Theme) {
  const resolved = choice === 'system' ? systemTheme() : choice
  document.documentElement.dataset.theme = resolved
}
\`\`\`

\`\`\`diff
-export const THEMES = ['light', 'dark'] as const
+export const THEMES = ['light', 'dark', 'system'] as const
\`\`\`

\`\`\`bash
pnpm install && pnpm build
\`\`\`

Links: the [pull request](https://example.com/pull/142), and the file [theme.ts](src/settings/theme.ts).`

const DIAGRAM_REPLY = `Here's the auth flow, from login to refresh:

\`\`\`mermaid
flowchart LR
  A[Login form] --> B{Valid?}
  B -- yes --> C[Issue session + refresh token]
  B -- no --> D[Show error]
  C --> E[App]
  E -->|token expires| F[Refresh once, shared by every tab]
  F --> E
\`\`\`

And the order of calls when two tabs expire together:

\`\`\`mermaid
sequenceDiagram
  participant T1 as Tab 1
  participant T2 as Tab 2
  participant L as Web Lock
  participant S as Server
  T1->>L: request "refresh"
  T2->>L: request "refresh"
  L-->>T1: granted
  T1->>S: POST /refresh
  S-->>T1: new tokens
  L-->>T2: granted (tokens already fresh)
\`\`\`

This one doesn't parse, so it stays code:

\`\`\`mermaid
flowchart LR
  A -->
\`\`\``

const HTML_REPLY = `Here's a mock of the settings page; scripts don't run in it.

\`\`\`html
<!doctype html>
<html>
  <body style="margin:0;font:14px system-ui;background:#f6f6f4;color:#1b1b1a">
    <main style="padding:20px;display:grid;gap:12px;max-width:420px">
      <h2 style="margin:0;font-size:18px">Appearance</h2>
      <label style="display:flex;justify-content:space-between;padding:12px;background:#fff;border-radius:10px;border:1px solid #e6e6e3">
        Theme <select><option>System</option><option>Dark</option><option>Light</option></select>
      </label>
      <label style="display:flex;justify-content:space-between;padding:12px;background:#fff;border-radius:10px;border:1px solid #e6e6e3">
        Reduce motion <input type="checkbox" checked>
      </label>
      <button style="justify-self:start;padding:8px 14px;border-radius:8px;border:0;background:#1b1b1a;color:#fff">Save</button>
      <script>document.body.style.background = 'red'</script>
    </main>
  </body>
</html>
\`\`\``

const IMAGE_REPLY = `Took a screenshot of the new appearance settings:

![Appearance settings in dark mode](${SAMPLE_IMAGE_PATH})

The status badge, inline:

![tests passing](${BADGE})

And the one on the design board, which stays unloaded until you ask:

![Design board](https://images.example.com/board/appearance.png)`

function rendering(thread: Thread, now: number): ThreadEvent[] {
  return new Log(thread.id, now - 50 * MINUTE)
    .turn('Summarize release 2.4 for the team')
    .item(say(TEXT_REPLY))
    .end('completed', { model: 'claude-sonnet-5-5', costMicros: 40_000 })
    .turn('Draw the auth flow')
    .item(say(DIAGRAM_REPLY))
    .end('completed', { model: 'claude-sonnet-5-5', costMicros: 52_000 })
    .turn('Mock the settings page in HTML')
    .item(say(HTML_REPLY))
    .end('completed', { model: 'claude-sonnet-5-5', costMicros: 61_000 })
    .turn('Show me what it looks like')
    .item(say(IMAGE_REPLY))
    .end('completed', { model: 'claude-sonnet-5-5', costMicros: 12_000 }).events
}

const MCP_OUTPUT = `[{"id":"ENG-412","title":"Dark mode for settings","state":"In Progress"},
 {"id":"ENG-398","title":"Token refresh race","state":"Done"}]`

const HELPER_REPORT = `Checked **12** call sites. Two read the token without waiting for a refresh:

- \`src/api/client.ts:88\`
- \`src/sync/poll.ts:31\``

function everyStep(thread: Thread, now: number): ThreadEvent[] {
  const root = thread.worktree.path
  const helper = id()
  const nested = (item: Item): Item =>
    item.kind.type === 'tool' ? { ...item, kind: { ...item.kind, parent: helper } } : item
  return new Log(thread.id, now - 70 * MINUTE)
    .turn('Audit how the app reads auth tokens, and fix what you find')
    .item(
      think('Start wide: find every read of the token, then check each against refresh.'),
      6 * SECOND,
    )
    .item(search('getToken\\('))
    .item(read(root, 'src/auth/token.ts'))
    .item(read(root, 'src/auth/refresh.ts'))
    .item(read(root, 'src/api/client.ts'))
    .item(
      tool({ type: 'web' }, 'https://datatracker.ietf.org/doc/html/rfc6749#section-6', {
        output:
          'Refreshing an Access Token: the client makes a refresh request to the token endpoint…',
      }),
    )
    .item(
      tool({ type: 'mcp' }, 'list_issues', {
        server: 'linear',
        output: MCP_OUTPUT,
      }),
    )
    .item({
      id: helper,
      status: 'done',
      kind: {
        type: 'tool',
        kind: { type: 'agent', steps: 3 },
        target: 'Check every token read waits for a refresh in progress',
        report: HELPER_REPORT,
        durationMs: 48_000,
      },
    })
    .item(nested(search('token\\b')))
    .item(nested(read(root, 'src/sync/poll.ts')))
    .item(nested(run('rg -n "getToken" src', 'src/api/client.ts:88\nsrc/sync/poll.ts:31', 0, 400)))
    .item({
      id: id(),
      status: 'done',
      kind: {
        type: 'plan',
        steps: [
          { text: 'Wait for refresh in the API client', status: 'done' },
          { text: 'Wait for refresh in the poller', status: 'done' },
          { text: 'Add a test for two readers during a refresh', status: 'done' },
        ],
      },
    })
    .item(
      tool({ type: 'edit', added: 6, removed: 2 }, `${root}/src/api/client.ts`, {
        path: `${root}/src/api/client.ts`,
        diff: `--- a/src/api/client.ts
+++ b/src/api/client.ts
@@ -85,6 +85,10 @@ export async function request(path: string) {
-  const token = getToken()
+  // A refresh in flight would hand out a token about to expire.
+  const token = await freshToken()
   return fetch(path, { headers: { authorization: \`Bearer \${token}\` } })`,
      }),
    )
    .item(tool({ type: 'other' }, 'TodoWrite'))
    .item(
      run(
        'pnpm test src/auth',
        ` \u001b[31m×\u001b[0m src/auth/client.test.ts > waits for a refresh in progress
   → expected 'old-token' to be 'new-token'

 Test Files  \u001b[31m1 failed\u001b[0m (1)`,
        1,
        4200,
      ),
    )
    .item({ id: id(), status: 'done', kind: { type: 'compaction' } })
    .item(run('pnpm test src/auth', ' Test Files  \u001b[32m4 passed\u001b[0m (4)', 0, 3900))
    .item({
      id: id(),
      status: 'denied',
      kind: { type: 'tool', kind: { type: 'command' }, target: 'git push --force' },
    })
    .item({
      id: id(),
      status: 'done',
      kind: { type: 'error', message: 'The Linear server timed out; continuing without it.' },
    })
    .item(say('Both readers now wait for a refresh in progress, and a test covers it.'))
    .end('completed', { model: 'claude-opus-5-5', costMicros: 2_140_000 })
    .note({
      type: 'context',
      usage: { used: 142_000, window: 200_000 },
    }).events
}

/** Logs by sample thread title. */
export const SHOWCASE_LOGS: Record<string, (thread: Thread, now: number) => ThreadEvent[]> = {
  'Everything a reply can show': rendering,
  'Every kind of step': everyStep,
}
