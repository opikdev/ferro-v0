import type { FileChange } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import {
  fileNote,
  hunkAt,
  hunkStarts,
  isGenerated,
  isTest,
  lastLine,
  rangeText,
  startsFolded,
  toFileDiff,
} from './patches'

const PATCH = `diff --git a/src/calc.py b/src/calc.py
index 1111111..2222222 100644
--- a/src/calc.py
+++ b/src/calc.py
@@ -4,3 +4,4 @@ def add(a, b):
 def sub(a, b):
-    return a + b
+    return a - b
+
 # end
@@ -20,2 +21,2 @@ def mul(a, b):
-    return a / b
+    return a * b
 # tail
`

function change(more: Partial<FileChange> = {}): FileChange {
  return {
    path: 'src/calc.py',
    oldPath: null,
    status: 'modified',
    added: 3,
    removed: 2,
    binary: false,
    truncated: false,
    similarity: null,
    oldMode: null,
    newMode: null,
    patch: PATCH,
    ...more,
  }
}

describe('a file diff', () => {
  const diff = toFileDiff(change())

  it('quotes the lines a range covers on its side', () => {
    expect(rangeText(diff, 'new', 5, 6)).toBe('    return a - b\n')
    expect(rangeText(diff, 'old', 5, 5)).toBe('    return a + b')
    expect(rangeText(diff, 'new', 21, 21)).toBe('    return a * b')
  })

  it('finds the hunk a line is in', () => {
    expect(hunkAt(diff, 'new', 6)).toBe(0)
    expect(hunkAt(diff, 'old', 20)).toBe(1)
    expect(hunkAt(diff, 'new', 15)).toBeUndefined()
  })

  it('puts each hunk’s actions over its first change', () => {
    expect(hunkStarts(diff)).toEqual([
      { side: 'old', line: 5 },
      { side: 'old', line: 20 },
    ])
    expect(lastLine(diff)).toEqual({ side: 'new', line: 22 })
  })
})

describe('a file with no lines', () => {
  it('says what changed instead', () => {
    const mode = change({
      patch: 'diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n',
      oldMode: '100644',
      newMode: '100755',
      added: 0,
      removed: 0,
    })
    expect(fileNote(mode)).toBe('Mode 644 → 755')
    expect(startsFolded(mode)).toBe(true)
    expect(fileNote(change({ binary: true, patch: '' }))).toBe('Binary file')
    expect(fileNote(change())).toBeNull()
    expect(startsFolded(change())).toBe(false)
  })
})

describe('kinds of file', () => {
  it('tells lockfiles and build output apart from code', () => {
    expect(isGenerated('pnpm-lock.yaml')).toBe(true)
    expect(isGenerated('crates/Cargo.lock')).toBe(true)
    expect(isGenerated('web/dist/app.js')).toBe(true)
    expect(isGenerated('src/lockscreen.ts')).toBe(false)
  })

  it('tells tests apart from code', () => {
    expect(isTest('src/theme.test.ts')).toBe(true)
    expect(isTest('tests/fixtures/rows.json')).toBe(true)
    expect(isTest('pkg/calc_test.go')).toBe(true)
    expect(isTest('src/testing-library.ts')).toBe(false)
  })
})
