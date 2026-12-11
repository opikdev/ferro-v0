import { describe, expect, it } from 'vitest'

import { allFolders, ancestors, changedFolders, fileTree, visibleRows } from './file-tree'

const FILES = [
  { path: 'README.md', status: null },
  { path: 'src/main.rs', status: null },
  { path: 'src/auth/passkey.rs', status: 'added' as const },
  { path: 'Cargo.toml', status: 'modified' as const },
  { path: 'docs/guide.md', status: null },
  { path: 'apps/desktop/src/app.tsx', status: null },
  { path: 'apps/desktop/src/main.tsx', status: null },
  { path: 'file10.txt', status: null },
  { path: 'file9.txt', status: null },
]

const shape = (open: string[]) =>
  visibleRows(fileTree(FILES), new Set(open)).map(
    ({ entry, depth }) => `${'  '.repeat(depth)}${entry.name}`,
  )

describe('fileTree', () => {
  it('lists folders first, then files, each by name with numbers in order', () => {
    expect(shape(['src', 'src/auth'])).toEqual([
      'apps/desktop/src',
      'docs',
      'src',
      '  auth',
      '    passkey.rs',
      '  main.rs',
      'Cargo.toml',
      'file9.txt',
      'file10.txt',
      'README.md',
    ])
  })

  it('folds a chain of lone folders into one row, opened by its deepest path', () => {
    expect(shape(['apps/desktop/src'])).toContain('  app.tsx')
    expect(allFolders(fileTree(FILES))).toContain('apps/desktop/src')
    expect(allFolders(fileTree(FILES))).not.toContain('apps')
  })

  it('keeps each row’s parent so ← can go up to it', () => {
    const rows = visibleRows(fileTree(FILES), new Set(['src', 'src/auth']))
    const passkey = rows.find((row) => row.entry.name === 'passkey.rs')
    expect(passkey?.parent).toBe('src/auth')
    expect(rows[0]?.parent).toBeNull()
  })

  it('opens just the folders that hold changes', () => {
    expect(changedFolders(fileTree(FILES))).toEqual(['src', 'src/auth'])
  })
})

describe('ancestors', () => {
  it('lists the folders above a path, outermost first', () => {
    expect(ancestors('a/b/c.ts')).toEqual(['a', 'a/b'])
    expect(ancestors('README.md')).toEqual([])
  })
})
