import type {
  BranchCommit,
  ChangeScope,
  FileChange,
  FileSides,
  FileStatus,
  RevertChange,
  RevertUndo,
} from '@ferro/protocol'
import { applyPatch, reversePatch, structuredPatch, type StructuredPatchHunk } from 'diff'

/** Dev only: what the sample threads changed, so the Changes card has every kind of file to show. */

const MINUTE = 60_000
const CONTEXT_LINES = 3
const TRUNCATE_AT = 3000
const PLAIN_MODE = '100644'
const RUN_MODE = '100755'

/** One file as a sample scope shows it; `now` and its path and mode change as it is reverted. */
interface SampleFile {
  path: string
  oldPath?: string
  old: string | null
  now: string | null
  oldMode?: string
  newMode?: string
  binary?: boolean
  similarity?: number
  /** Put back whole, so it no longer differs. */
  reverted?: boolean
}

const THEME_BEFORE = `import { readable } from './store'

export type Theme = 'light' | 'system'

const DEFAULT_THEME: Theme = 'system'

/** The theme the app starts in, before settings load. */
export function initialTheme(): Theme {
  const saved = localStorage.getItem('theme')
  return saved === 'light' ? saved : DEFAULT_THEME
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  root.classList.toggle('light', theme === 'light')
}

export function watchSystem(onChange: (dark: boolean) => void): () => void {
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = () => onChange(query.matches)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

export function label(theme: Theme): string {
  switch (theme) {
    case 'light':
      return 'Light'
    case 'system':
      return 'Match the system'
  }
}

export const themes = readable<Theme[]>(['light', 'system'])
`

const THEME_AFTER = `import { readable } from './store'

export type Theme = 'light' | 'dark' | 'system'

const DEFAULT_THEME: Theme = 'system'
const STORAGE_KEY = 'ferro.theme'

/** The theme the app starts in, before settings load. */
export function initialTheme(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY)
  return saved === 'light' || saved === 'dark' ? saved : DEFAULT_THEME
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  root.classList.toggle('light', theme === 'light')
  root.classList.toggle('dark', theme === 'dark')
  localStorage.setItem(STORAGE_KEY, theme)
}

export function watchSystem(onChange: (dark: boolean) => void): () => void {
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = () => onChange(query.matches)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

export function label(theme: Theme): string {
  switch (theme) {
    case 'light':
      return 'Light'
    case 'dark':
      return 'Dark'
    case 'system':
      return 'Match the system'
  }
}

export const themes = readable<Theme[]>(['light', 'dark', 'system'])
`

const PICKER = `import { applyTheme, label, type Theme, themes } from './theme'

/** Three buttons, one per theme; the current one is pressed. */
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  return (
    <div role="radiogroup" aria-label="Theme" className="flex gap-1">
      {themes.get().map((theme) => (
        <button
          key={theme}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => {
            applyTheme(theme)
            onChange(theme)
          }}
        >
          {label(theme)}
        </button>
      ))}
    </div>
  )
}
`

const THEME_TEST = `import { describe, expect, it } from 'vitest'

import { initialTheme, label } from './theme'

describe('theme', () => {
  it('starts from the saved theme', () => {
    localStorage.setItem('ferro.theme', 'dark')
    expect(initialTheme()).toBe('dark')
  })

  it('names each theme', () => {
    expect(label('dark')).toBe('Dark')
  })
})
`

const STORE_BEFORE = `export function readable<T>(value: T) {
  return { get: () => value }
}
`

const STORE_AFTER = `export function readable<T>(value: T) {
  const listeners = new Set<(next: T) => void>()
  return {
    get: () => value,
    subscribe: (listener: (next: T) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
`

const LEGACY = `/** Colours from before the theme tokens; nothing reads them now. */
export const LEGACY = {
  background: '#ffffff',
  foreground: '#111111',
  accent: '#3366ff',
  border: '#e5e5e5',
  muted: '#777777',
}
`

const INDEX_BEFORE = `export { applyTheme, initialTheme } from './theme'
export { readable } from './store'
export const SETTINGS_VERSION = 3
`

const INDEX_AFTER = `export { applyTheme, initialTheme } from './theme'
export { readable } from './store'
export const SETTINGS_VERSION = 4
`

const RELEASE = `#!/bin/sh
set -eu
pnpm build
pnpm publish --no-git-checks
`

const TOKENS = `:root {
  --bg: #0c0c0b;
  --fg: #ededea;
  --accent: #c3ee70;
}
`

const lockfile = (packages: number): string =>
  `lockfileVersion: '9.0'\n\npackages:\n${Array.from(
    { length: packages },
    (_, index) =>
      `\n  '@sample/package-${index}@1.${index % 9}.0':\n    resolution: {integrity: sha512-${index.toString(36).padStart(8, '0')}}\n    engines: {node: '>=20'}`,
  ).join('\n')}\n`

const FIXTURES = `[\n${Array.from({ length: 3400 }, (_, index) => `  { "id": ${index}, "name": "row ${index}" },`).join('\n')}\n]\n`

const theme = (): SampleFile => ({
  path: 'src/settings/theme.ts',
  old: THEME_BEFORE,
  now: THEME_AFTER,
})
const picker = (): SampleFile => ({ path: 'src/settings/theme-picker.tsx', old: null, now: PICKER })
const themeTest = (): SampleFile => ({
  path: 'src/settings/theme.test.ts',
  old: null,
  now: THEME_TEST,
})
const store = (): SampleFile => ({
  path: 'src/settings/store.ts',
  old: STORE_BEFORE,
  now: STORE_AFTER,
})
const tokens = (): SampleFile => ({ path: 'src/settings/tokens.css', old: null, now: TOKENS })

function uncommitted(): SampleFile[] {
  return [
    theme(),
    picker(),
    themeTest(),
    store(),
    { path: 'src/settings/legacy-colors.ts', old: LEGACY, now: null },
    {
      path: 'src/settings/index.ts',
      oldPath: 'src/settings/main.ts',
      old: INDEX_BEFORE,
      now: INDEX_AFTER,
      similarity: 92,
    },
    {
      path: 'scripts/release.sh',
      old: RELEASE,
      now: RELEASE,
      oldMode: PLAIN_MODE,
      newMode: RUN_MODE,
    },
    { path: 'assets/settings-hero.png', old: '', now: '', binary: true },
    { path: 'pnpm-lock.yaml', old: lockfile(40), now: lockfile(240) },
    { path: 'tests/fixtures/rows.json', old: null, now: FIXTURES },
  ]
}

const COMMITS: { commit: BranchCommit; files: () => SampleFile[] }[] = [
  {
    commit: {
      sha: 'b3f1c0de9a7e44d2a1c5e8f0b6d4a2c1e9f7b5d3',
      subject: 'Wire the store to tell its listeners',
      author: 'Builder',
      time: Date.now() - 6 * MINUTE,
      added: 8,
      removed: 1,
    },
    files: () => [store()],
  },
  {
    commit: {
      sha: 'a91e2f7c3b5d4e6f8a0b1c2d3e4f5a6b7c8d9e0f',
      subject: 'Add the theme tokens',
      author: 'Builder',
      time: Date.now() - 12 * MINUTE,
      added: 5,
      removed: 0,
    },
    files: () => [tokens()],
  },
]

/** Each sample thread's changes by scope; a thread missing here changed nothing. */
const SCOPES: Record<string, { turn: () => SampleFile[]; branch: () => SampleFile[] }> = {
  'Dark mode for settings': {
    turn: () => [theme(), picker(), themeTest()],
    branch: () => [tokens(), ...uncommitted()],
  },
  'Fix token refresh race': {
    turn: () => [store()],
    branch: () => [store()],
  },
}

/** The uncommitted files of each thread, as reverts leave them. */
const working = new Map<string, SampleFile[]>()
/** What each revert changed, so it can be undone. */
const undos = new Map<string, SampleFile[]>()

function workingFiles(title: string): SampleFile[] {
  let files = working.get(title)
  if (!files) {
    files = title in SCOPES ? uncommitted() : []
    working.set(title, files)
  }
  return files
}

function filesFor(title: string, scope: ChangeScope): SampleFile[] {
  const scopes = SCOPES[title]
  switch (scope.type) {
    case 'uncommitted':
      return workingFiles(title)
    case 'turn':
      return scopes?.turn() ?? []
    case 'branch':
      return scopes?.branch() ?? []
    case 'commits': {
      if (!scopes) return []
      const first = COMMITS.findIndex((each) => each.commit.sha === scope.first)
      const last = COMMITS.findIndex((each) => each.commit.sha === scope.last)
      if (first < 0 || last < 0) throw new Error(`there's no commit ${scope.first} on the branch`)
      return COMMITS.slice(Math.min(first, last), Math.max(first, last) + 1).flatMap((each) =>
        each.files(),
      )
    }
  }
}

function hunksOf(file: SampleFile, ignoreWhitespace: boolean): StructuredPatchHunk[] {
  if (file.binary) return []
  return structuredPatch(
    file.oldPath ?? file.path,
    file.path,
    file.old ?? '',
    file.now ?? '',
    '',
    '',
    { context: CONTEXT_LINES, ignoreWhitespace },
  ).hunks
}

/** A side of a hunk header; git writes a side with no lines as starting one line earlier. */
function side(start: number, count: number): string {
  return `${count === 0 ? Math.max(0, start - 1) : start},${count}`
}

function changeOf(file: SampleFile, ignoreWhitespace = false): FileChange | null {
  if (file.reverted) return null
  const hunks = hunksOf(file, ignoreWhitespace)
  const modeChanged = file.oldMode !== undefined && file.oldMode !== file.newMode
  const renamed = file.oldPath !== undefined && file.oldPath !== file.path
  const binaryChanged = file.binary === true && file.now !== null
  if (hunks.length === 0 && !modeChanged && !renamed && !binaryChanged) return null
  const status: FileStatus =
    file.old === null ? 'added' : file.now === null ? 'deleted' : renamed ? 'renamed' : 'modified'
  const from = renamed ? file.oldPath : file.path
  const header = [`diff --git a/${from} b/${file.path}`]
  if (status === 'added') header.push(`new file mode ${PLAIN_MODE}`)
  if (status === 'deleted') header.push(`deleted file mode ${PLAIN_MODE}`)
  if (modeChanged) header.push(`old mode ${file.oldMode}`, `new mode ${file.newMode}`)
  if (renamed)
    header.push(
      `similarity index ${file.similarity ?? 100}%`,
      `rename from ${file.oldPath}`,
      `rename to ${file.path}`,
    )
  if (file.binary) header.push(`Binary files a/${from} and b/${file.path} differ`)
  else if (hunks.length > 0)
    header.push(
      status === 'added' ? '--- /dev/null' : `--- a/${from}`,
      status === 'deleted' ? '+++ /dev/null' : `+++ b/${file.path}`,
    )
  let added = 0
  let removed = 0
  let sent = 0
  let truncated = false
  const body: string[] = []
  for (const hunk of hunks) {
    const lines: string[] = []
    let oldCount = 0
    let newCount = 0
    for (const line of hunk.lines) {
      const sign = line[0]
      if (sign === '+') added += 1
      if (sign === '-') removed += 1
      if (sign === '\\') {
        if (sent < TRUNCATE_AT) lines.push(line)
        continue
      }
      if (sent >= TRUNCATE_AT) {
        truncated = true
        continue
      }
      sent += 1
      if (sign !== '+') oldCount += 1
      if (sign !== '-') newCount += 1
      lines.push(line)
    }
    if (oldCount + newCount === 0) continue
    body.push(`@@ -${side(hunk.oldStart, oldCount)} +${side(hunk.newStart, newCount)} @@`, ...lines)
  }
  return {
    path: file.path,
    oldPath: renamed ? (file.oldPath ?? null) : null,
    status,
    added,
    removed,
    binary: file.binary === true,
    truncated,
    similarity: renamed ? (file.similarity ?? 100) : null,
    oldMode: modeChanged || status === 'deleted' ? (file.oldMode ?? PLAIN_MODE) : null,
    newMode: modeChanged || status === 'added' ? (file.newMode ?? PLAIN_MODE) : null,
    patch: `${[...header, ...body].join('\n')}\n`,
  }
}

function revert(title: string, { thread, path, hunk }: RevertChange): RevertUndo {
  const files = workingFiles(title)
  const file = files.find((each) => each.path === path)
  if (!file || changeOf(file) === null)
    throw new Error(`${path} has no uncommitted change to put back`)
  const snapshot = crypto.randomUUID().replaceAll('-', '')
  undos.set(snapshot, [{ ...file }])
  if (hunk === null) {
    file.reverted = true
    return { thread, snapshot, paths: [path] }
  }
  const patch = structuredPatch(path, path, file.old ?? '', file.now ?? '', '', '', {
    context: CONTEXT_LINES,
  })
  const chosen = patch.hunks[hunk]
  if (!chosen) throw new Error(`${path} has no uncommitted change to put back`)
  const reverted = applyPatch(file.now ?? '', reversePatch({ ...patch, hunks: [chosen] }))
  if (reverted === false) throw new Error(`couldn't put back that part of ${path}`)
  file.now = reverted
  return { thread, snapshot, paths: [path] }
}

function undo(title: string, snapshot: string): null {
  const saved = undos.get(snapshot)
  if (!saved) throw new Error('that revert can no longer be undone')
  const files = workingFiles(title)
  for (const before of saved) {
    const index = files.findIndex((each) => each.path === before.path)
    if (index >= 0) files[index] = before
  }
  undos.delete(snapshot)
  return null
}

export function isSampleChangesCall(method: string): boolean {
  return method.startsWith('changes.')
}

/** Answers a `changes.*` call for the sample thread titled `title`, in the shape ferrod would. */
export function callSampleChanges(title: string, method: string, params: unknown): unknown {
  switch (method) {
    case 'changes.get':
      return filesFor(title, scopeOf(params))
        .map((file) => changeOf(file, field(params, 'ignoreWhitespace') === true))
        .filter((each) => each !== null)
    case 'changes.commits':
      return title in SCOPES ? COMMITS.map((each) => each.commit) : []
    case 'changes.sides': {
      const path = text(params, 'path')
      const file = filesFor(title, scopeOf(params)).find((each) => each.path === path)
      const sides: FileSides = { old: file?.old ?? null, new: file?.now ?? null }
      return sides
    }
    case 'changes.revert': {
      const hunk = field(params, 'hunk')
      return revert(title, {
        thread: text(params, 'thread'),
        path: text(params, 'path'),
        hunk: typeof hunk === 'number' ? hunk : null,
      })
    }
    case 'changes.undo':
      return undo(title, text(params, 'snapshot'))
    default:
      throw new Error(`the samples can't answer ${method}`)
  }
}

function scopeOf(params: unknown): ChangeScope {
  const scope = field(params, 'scope')
  switch (field(scope, 'type')) {
    case 'turn':
      return { type: 'turn', turn: text(scope, 'turn') }
    case 'uncommitted':
      return { type: 'uncommitted' }
    case 'branch':
      return { type: 'branch' }
    case 'commits':
      return { type: 'commits', first: text(scope, 'first'), last: text(scope, 'last') }
    default:
      throw new Error('a scope is needed')
  }
}

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

function text(params: unknown, key: string): string {
  const value = field(params, key)
  if (typeof value !== 'string') throw new Error(`${key} is needed`)
  return value
}
