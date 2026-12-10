import {
  type ContextMenuParams,
  Menu,
  type MenuItemConstructorOptions,
  type WebContents,
} from 'electron'

/** How many spelling fixes to offer, as macOS apps do. */
const MAX_SUGGESTIONS = 5
const LOOK_UP_CHARS = 24

type Params = Pick<
  ContextMenuParams,
  'isEditable' | 'selectionText' | 'editFlags' | 'misspelledWord' | 'dictionarySuggestions'
>

/**
 * Electron draws no right-click menu of its own, so text had no Copy, Paste or spelling fixes.
 * A right-click the page handles itself never gets here.
 */
export function textMenuItems(
  params: Params,
  contents: Pick<WebContents, 'replaceMisspelling' | 'session' | 'showDefinitionForSelection'>,
): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = []
  const separator = { type: 'separator' } as const
  const selection = params.selectionText.trim()

  if (params.misspelledWord) {
    const fixes = params.dictionarySuggestions.slice(0, MAX_SUGGESTIONS)
    items.push(
      ...(fixes.length > 0
        ? fixes.map((fix) => ({ label: fix, click: () => contents.replaceMisspelling(fix) }))
        : [{ label: 'No Guesses Found', enabled: false }]),
      {
        label: 'Learn Spelling',
        click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      },
      separator,
    )
  }
  if (selection && process.platform === 'darwin') {
    const word =
      selection.length > LOOK_UP_CHARS ? `${selection.slice(0, LOOK_UP_CHARS)}…` : selection
    items.push(
      { label: `Look Up “${word}”`, click: () => contents.showDefinitionForSelection() },
      separator,
    )
  }
  if (params.isEditable) {
    items.push(
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { role: 'pasteAndMatchStyle', enabled: params.editFlags.canPaste },
      separator,
      { role: 'selectAll', enabled: params.editFlags.canSelectAll },
    )
  } else if (selection) {
    items.push({ role: 'copy' })
  }
  return items.at(-1)?.type === 'separator' ? items.slice(0, -1) : items
}

export function showTextMenus(contents: WebContents): void {
  contents.on('context-menu', (_event, params) => {
    const items = textMenuItems(params, contents)
    if (items.length > 0) Menu.buildFromTemplate(items).popup()
  })
}
