import { execFileSync } from 'node:child_process'
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

import type { FileContent, FileStatus, WorktreeFile } from '@ferro/protocol'
import { app } from 'electron'

import { SAMPLE_IMAGE_PATH, SAMPLE_IMAGE_SVG } from './sample-showcase'

/*
 * Dev only: every sample thread's worktree is Ferro's own repo, so the Files card has a real tree
 * to show, plus the files the sample messages link to and one of each odd case it must handle.
 */

/** The repo the dev app runs from; sample threads read and run in it. */
export const SAMPLE_REPO = resolve(app.getAppPath(), '../..')

/** Files the sample messages link to; they aren't in the repo, so they read as a stub. */
const LINKED = [
  'src/settings/theme.ts',
  'src/settings/theme-picker.tsx',
  'src/settings/store.ts',
  'src/auth/refresh.ts',
  'src/session.ts',
  'src/api/client.ts',
]
const LARGE = 'logs/build.log'
const BINARY = 'assets/app.bin'
const EMPTY = 'src/settings/.keep'
const DELETED = 'src/auth/legacy-token.ts'
const LARGE_BYTES = 5 * 1024 * 1024
const MAX_TEXT_BYTES = 1024 * 1024
const SNIFF_BYTES = 8000
const IMAGES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

const STATUSES: Readonly<Record<string, FileStatus>> = {
  'src/settings/theme.ts': 'modified',
  'src/settings/theme-picker.tsx': 'added',
  'src/settings/store.ts': 'modified',
  [DELETED]: 'deleted',
  'src/auth/refresh.ts': 'renamed',
}

let repoFiles: string[] | null = null

function listRepo(): string[] {
  repoFiles ??= execFileSync('git', ['ls-files'], { cwd: SAMPLE_REPO, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
  return repoFiles
}

export function sampleFiles(): WorktreeFile[] {
  const paths = new Set([
    ...listRepo(),
    ...LINKED,
    LARGE,
    BINARY,
    EMPTY,
    DELETED,
    SAMPLE_IMAGE_PATH,
  ])
  return [...paths].toSorted().map((path) => ({ path, status: STATUSES[path] ?? null }))
}

export function readSampleFile(path: string): FileContent {
  if (path === SAMPLE_IMAGE_PATH) {
    const data = Buffer.from(SAMPLE_IMAGE_SVG)
    return {
      type: 'image',
      mime: 'image/svg+xml',
      data: data.toString('base64'),
      size: data.length,
    }
  }
  if (path === LARGE) {
    const line = 'vite v8.4.2 building for production… transformed 1,204 modules in 812ms\n'
    const text = line.repeat(Math.ceil(MAX_TEXT_BYTES / line.length)).slice(0, MAX_TEXT_BYTES)
    return { type: 'text', text, truncated: true, size: LARGE_BYTES }
  }
  if (path === BINARY) return { type: 'binary', size: 48_213 }
  if (path === EMPTY) return { type: 'text', text: '', truncated: false, size: 0 }
  if (!listRepo().includes(path)) {
    const text = `// ${path}\nexport {}\n`
    return { type: 'text', text, truncated: false, size: text.length }
  }
  return readRepoFile(path)
}

function readRepoFile(path: string): FileContent {
  const full = join(SAMPLE_REPO, path)
  const size = statSync(full).size
  const image = IMAGES[extname(path).toLowerCase()]
  const bytes = readStart(full, image ? size : MAX_TEXT_BYTES)
  if (image) return { type: 'image', mime: image, data: bytes.toString('base64'), size }
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return { type: 'binary', size }
  return { type: 'text', text: bytes.toString('utf8'), truncated: size > bytes.length, size }
}

function readStart(path: string, limit: number): Buffer {
  const buffer = Buffer.alloc(Math.min(limit, statSync(path).size))
  const handle = openSync(path, 'r')
  try {
    readSync(handle, buffer, 0, buffer.length, 0)
  } finally {
    closeSync(handle)
  }
  return buffer
}
