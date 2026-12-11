import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { fileIconName, folderIconName } from './file-icons'
import { EXTENSIONS, FILE_NAMES, FOLDERS } from './icons/table'

describe('fileIconName', () => {
  it('prefers a known name, then the longest extension', () => {
    expect(fileIconName('package.json')).toBe('nodejs')
    expect(fileIconName('README.md')).toBe('readme')
    expect(fileIconName('Makefile')).toBe('makefile')
    expect(fileIconName('Dockerfile')).toBe('docker')
    expect(fileIconName('app.test.ts')).toBe('test-ts')
    expect(fileIconName('types.d.ts')).toBe('typescript-def')
    expect(fileIconName('main.rs')).toBe('rust')
    expect(fileIconName('index.ts')).toBe('typescript')
    expect(fileIconName('notes.unheardof')).toBe('file')
    expect(fileIconName('LICENSE-noext')).toBe('file')
  })
})

describe('folderIconName', () => {
  it('names common folders and flips open and closed', () => {
    expect(folderIconName('src', false)).toBe('folder-src')
    expect(folderIconName('src', true)).toBe('folder-src-open')
    expect(folderIconName('.github', false)).toBe('folder-github')
    expect(folderIconName('Tests', false)).toBe('folder-test')
    expect(folderIconName('whatever', true)).toBe('folder-open')
  })
})

describe('the sprite', () => {
  it('holds every icon the table names', () => {
    const sprite = readFileSync(join(import.meta.dirname, 'icons/sprite.svg'), 'utf8')
    const named = [
      ...Object.values(FILE_NAMES),
      ...Object.values(EXTENSIONS),
      ...Object.values(FOLDERS).flat(),
      'file',
      'folder',
      'folder-open',
    ]
    for (const icon of new Set(named)) expect(sprite).toContain(`id="file-icon-${icon}"`)
  })
})
