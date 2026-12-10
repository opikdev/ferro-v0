import { describe, expect, it, vi } from 'vitest'

import { textMenuItems } from './text-menu'

vi.mock('electron', () => ({ Menu: {} }))

const flags = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }
const contents = {
  replaceMisspelling: vi.fn<(word: string) => void>(),
  showDefinitionForSelection: vi.fn<() => void>(),
  session: { addWordToSpellCheckerDictionary: vi.fn<(word: string) => boolean>() },
}

function labels(params: Partial<Parameters<typeof textMenuItems>[0]>) {
  const items = textMenuItems(
    {
      isEditable: false,
      selectionText: '',
      misspelledWord: '',
      dictionarySuggestions: [],
      editFlags: flags as Parameters<typeof textMenuItems>[0]['editFlags'],
      ...params,
    },
    contents as unknown as Parameters<typeof textMenuItems>[1],
  )
  return items.map((item) => item.label ?? item.role ?? item.type)
}

describe('textMenuItems', () => {
  it('offers editing in a field', () => {
    expect(labels({ isEditable: true })).toEqual([
      'cut',
      'copy',
      'paste',
      'pasteAndMatchStyle',
      'separator',
      'selectAll',
    ])
  })

  it('offers spelling fixes first for a misspelled word', () => {
    const items = labels({
      isEditable: true,
      misspelledWord: 'recieve',
      dictionarySuggestions: ['receive', 'relieve'],
    })
    expect(items.slice(0, 4)).toEqual(['receive', 'relieve', 'Learn Spelling', 'separator'])
  })

  it('offers Copy for selected text outside a field, and nothing for a bare click', () => {
    expect(labels({ selectionText: 'ferrod' }).at(-1)).toBe('copy')
    expect(labels({})).toEqual([])
  })
})
