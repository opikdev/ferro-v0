import type { FileChange } from '@ferro/protocol'
import { type FileDiffMetadata, getSingularPatch, type SelectedLineRange } from '@pierre/diffs'

/** Past this many changed lines a file starts folded, so one huge diff doesn't bury the rest. */
const LARGE_DIFF_LINES = 1000

const LOCKFILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'go.sum',
  'uv.lock',
  'flake.lock',
])
const GENERATED = /(^|\/)(dist|build|out|generated|__generated__)\/|\.min\.(js|css)$|\.map$/
const TESTS = /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.[^./]+$|_test\.(go|py|rs)$/

export type Side = 'old' | 'new'

/** A file's diff as the viewer takes it; the cache key moves whenever the patch does. */
export function toFileDiff(file: FileChange): FileDiffMetadata {
  return { ...getSingularPatch(file.patch), cacheKey: `${file.path}:${fingerprint(file)}` }
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** A lockfile or a build's output: a diff nobody reads line by line. */
export function isGenerated(path: string): boolean {
  return LOCKFILES.has(fileName(path)) || path.endsWith('.lock') || GENERATED.test(path)
}

export function isTest(path: string): boolean {
  return TESTS.test(path)
}

/** Whether git sent lines for the file: a binary, a mode change or a pure rename has none. */
export function hasLines(file: FileChange): boolean {
  return !file.binary && file.patch.includes('\n@@ ')
}

/** Whether the file starts folded: no lines to show, a generated file, or a huge diff. */
export function startsFolded(file: FileChange): boolean {
  return !hasLines(file) || isGenerated(file.path) || file.added + file.removed > LARGE_DIFF_LINES
}

/** What a header says about a file beyond its path, when its status alone doesn't say it. */
export function fileNote(file: FileChange): string | null {
  if (file.binary) return 'Binary file'
  if (file.oldMode !== null && file.newMode !== null && file.oldMode !== file.newMode)
    return `Mode ${shortMode(file.oldMode)} → ${shortMode(file.newMode)}`
  if (file.status === 'renamed' && !hasLines(file)) return 'No content changes'
  return null
}

function shortMode(mode: string): string {
  return mode.slice(-3)
}

export function toSide(side: SelectedLineRange['side']): Side {
  return side === 'deletions' ? 'old' : 'new'
}

export function toAnnotationSide(side: Side): 'deletions' | 'additions' {
  return side === 'old' ? 'deletions' : 'additions'
}

/** The text of `line` on `side` of a file's diff, when the diff holds that line. */
export function lineText(diff: FileDiffMetadata, side: Side, line: number): string | undefined {
  const lines = side === 'old' ? diff.deletionLines : diff.additionLines
  if (!diff.isPartial) return lines[line - 1]
  for (const hunk of diff.hunks) {
    const start = side === 'old' ? hunk.deletionStart : hunk.additionStart
    const count = side === 'old' ? hunk.deletionCount : hunk.additionCount
    const index = side === 'old' ? hunk.deletionLineIndex : hunk.additionLineIndex
    if (line >= start && line < start + count) return lines[index + line - start]
  }
  return undefined
}

/** The lines `from` to `to` on `side`, as they read, for a comment to quote. */
export function rangeText(diff: FileDiffMetadata, side: Side, from: number, to: number): string {
  const lines: string[] = []
  for (let line = Math.min(from, to); line <= Math.max(from, to); line += 1) {
    const text = lineText(diff, side, line)
    if (text !== undefined) lines.push(text.replace(/\r?\n$/, ''))
  }
  return lines.join('\n')
}

/** Which hunk holds `line` on `side`, counted from 0. */
export function hunkAt(diff: FileDiffMetadata, side: Side, line: number): number | undefined {
  const index = diff.hunks.findIndex((hunk) => {
    const start = side === 'old' ? hunk.deletionStart : hunk.additionStart
    const count = side === 'old' ? hunk.deletionCount : hunk.additionCount
    return line >= start && line < start + count
  })
  return index < 0 ? undefined : index
}

/** Where each hunk's first change is: the row its actions float over. */
export function hunkStarts(diff: FileDiffMetadata): { side: Side; line: number }[] {
  return diff.hunks.map((hunk) => {
    let oldLine = hunk.deletionStart
    let newLine = hunk.additionStart
    for (const content of hunk.hunkContent) {
      if (content.type === 'context') {
        oldLine += content.lines
        newLine += content.lines
        continue
      }
      return content.deletions > 0 ? { side: 'old', line: oldLine } : { side: 'new', line: newLine }
    }
    return { side: 'new', line: hunk.additionStart }
  })
}

/** The last line the diff shows, where a note about the rest can go. */
export function lastLine(diff: FileDiffMetadata): { side: Side; line: number } | null {
  const hunk = diff.hunks.at(-1)
  if (!hunk) return null
  return hunk.additionCount > 0
    ? { side: 'new', line: hunk.additionStart + hunk.additionCount - 1 }
    : { side: 'old', line: hunk.deletionStart + hunk.deletionCount - 1 }
}

/** Identifies a file's diff, so a viewed mark can tell when the file changed again. */
export function fingerprint(file: FileChange): string {
  let hash = FNV_OFFSET
  for (let index = 0; index < file.patch.length; index += 1) {
    hash = Math.imul(hash ^ file.patch.charCodeAt(index), FNV_PRIME) >>> 0
  }
  return `${file.added}-${file.removed}-${hash.toString(36)}`
}

const FNV_OFFSET = 0x811c9dc5
const FNV_PRIME = 0x01000193
