import { describe, expect, it } from 'vitest'

import { changedFolders, fileTree, visibleRows } from './file-tree'

const FILES = [
  { path: 'README.md', status: null },
  { path: 'src/main.rs', status: null },
  { path: 'src/auth/passkey.rs', status: 'added' as const },
  { path: 'Cargo.toml', status: 'modified' as const },
  { path: 'docs/guide.md', status: null },
]

describe('fileTree', () => {
  it('lists folders first, then files, each by name', () => {
    const rows = visibleRows(fileTree(FILES), new Set(['src', 'src/auth']))
    expect(rows.map(({ entry, depth }) => `${'  '.repeat(depth)}${entry.name}`)).toEqual([
      'docs',
      'src',
      '  auth',
      '    passkey.rs',
      '  main.rs',
      'Cargo.toml',
      'README.md',
    ])
  })

  it('opens just the folders that hold changes', () => {
    expect(changedFolders(fileTree(FILES))).toEqual(['src', 'src/auth'])
  })
})
