/**
 * Every app command, read by both the native menu and the window. Keys are written `mod+shift+p`:
 * `mod` is ⌘ on macOS and Ctrl elsewhere; the last part is the key.
 */
export const COMMANDS = {
  newThread: { label: 'New thread', keys: ['mod+n'] },
  addProject: { label: 'Add project…', keys: [] },
  newTab: { label: 'Open tool…', keys: ['mod+t'] },
  closeTab: { label: 'Close tab', keys: ['mod+w'] },
  closeCard: { label: 'Close card', keys: ['mod+shift+w'] },
  closeAllTools: { label: 'Close all tools', keys: ['alt+mod+w'] },
  toggleBeside: { label: 'Thread beside', keys: ['mod+\\'] },
  showChanges: { label: 'Show Changes', keys: ['alt+mod+1'] },
  showFiles: { label: 'Show Files', keys: ['alt+mod+2'] },
  showShell: { label: 'Show Terminal', keys: ['alt+mod+3'] },
  showDevServer: { label: 'Show Dev server', keys: ['alt+mod+4'] },
  showPreview: { label: 'Show Browser', keys: ['alt+mod+5'] },
  showBoard: { label: 'Show Board', keys: ['alt+mod+6'] },
  reopenTab: { label: 'Reopen closed tab', keys: ['mod+shift+t'] },
  splitRight: { label: 'Split right', keys: ['mod+d'] },
  splitDown: { label: 'Split down', keys: ['mod+shift+d'] },
  maximizeCard: { label: 'Maximize card', keys: ['mod+shift+enter'] },
  focusLeft: { label: 'Card on the left', keys: ['alt+mod+left'] },
  focusRight: { label: 'Card on the right', keys: ['alt+mod+right'] },
  focusUp: { label: 'Card above', keys: ['alt+mod+up'] },
  focusDown: { label: 'Card below', keys: ['alt+mod+down'] },
  moveTabLeft: { label: 'Move tab to the card on the left', keys: ['alt+mod+shift+left'] },
  moveTabRight: { label: 'Move tab to the card on the right', keys: ['alt+mod+shift+right'] },
  moveTabUp: { label: 'Move tab to the card above', keys: ['alt+mod+shift+up'] },
  moveTabDown: { label: 'Move tab to the card below', keys: ['alt+mod+shift+down'] },
  previousTab: { label: 'Previous tab', keys: ['mod+shift+['] },
  nextTab: { label: 'Next tab', keys: ['mod+shift+]'] },
  lastUsedTab: { label: 'Last used tab', keys: ['ctrl+tab'] },
  tab1: { label: 'Tab 1', keys: ['mod+1'] },
  tab2: { label: 'Tab 2', keys: ['mod+2'] },
  tab3: { label: 'Tab 3', keys: ['mod+3'] },
  tab4: { label: 'Tab 4', keys: ['mod+4'] },
  tab5: { label: 'Tab 5', keys: ['mod+5'] },
  tab6: { label: 'Tab 6', keys: ['mod+6'] },
  tab7: { label: 'Tab 7', keys: ['mod+7'] },
  tab8: { label: 'Tab 8', keys: ['mod+8'] },
  lastTab: { label: 'Last tab', keys: ['mod+9'] },
  settings: { label: 'Settings…', keys: ['mod+,'] },
  checkForUpdates: { label: 'Check for updates…', keys: [] },
  palette: { label: 'Command palette', keys: ['mod+k', 'mod+shift+p'] },
  quickOpen: { label: 'Go to file', keys: ['mod+p'] },
  toggleSidebar: { label: 'Toggle sidebar', keys: ['mod+b'] },
  nextNeedsYou: { label: 'Next thread that needs you', keys: ['mod+j'] },
  previousThread: { label: 'Previous thread', keys: ['alt+up'] },
  nextThread: { label: 'Next thread', keys: ['alt+down'] },
  find: { label: 'Find', keys: ['mod+f'] },
  refresh: { label: 'Refresh', keys: ['mod+r'] },
  hardRefresh: { label: 'Reload without cache', keys: ['mod+shift+r'] },
  back: { label: 'Back', keys: ['mod+['] },
  forward: { label: 'Forward', keys: ['mod+]'] },
  focusAddress: { label: 'Go to address', keys: ['mod+l'] },
  devtools: { label: 'Developer tools', keys: ['alt+mod+i'] },
  toggleWrap: { label: 'Wrap long lines', keys: ['alt+z'] },
  copyRelativePath: { label: 'Copy relative path', keys: ['alt+mod+c'] },
  previousMessage: { label: 'Previous message', keys: ['mod+up'] },
  nextMessage: { label: 'Next message', keys: ['mod+down'] },
  keyboardShortcuts: { label: 'Keyboard shortcuts', keys: [] },
  dictate: { label: 'Dictate', keys: ['ctrl+alt+d'] },
} as const satisfies Record<string, { label: string; keys: readonly string[] }>

export type CommandId = keyof typeof COMMANDS

export function isCommandId(value: unknown): value is CommandId {
  return typeof value === 'string' && Object.hasOwn(COMMANDS, value)
}

export interface Chord {
  mod: boolean
  shift: boolean
  alt: boolean
  ctrl: boolean
  /** Lower case: `k`, `,`, `enter`, `up`, `f2`. */
  key: string
}

const MODIFIERS = new Set(['mod', 'shift', 'alt', 'ctrl'])

export function parseChord(keys: string): Chord {
  const parts = keys.toLowerCase().split('+')
  const key = parts.at(-1) ?? ''
  if (!key || MODIFIERS.has(key))
    throw new Error(`a shortcut needs a key after its modifiers: "${keys}"`)
  const mods = new Set(parts.slice(0, -1))
  for (const mod of mods) {
    if (!MODIFIERS.has(mod)) throw new Error(`unknown modifier "${mod}" in "${keys}"`)
  }
  return {
    mod: mods.has('mod'),
    shift: mods.has('shift'),
    alt: mods.has('alt'),
    ctrl: mods.has('ctrl'),
    key,
  }
}

const MAC_KEY_SYMBOLS: Record<string, string> = {
  enter: '↵',
  escape: 'Esc',
  backspace: '⌫',
  delete: '⌦',
  tab: '⇥',
  space: 'Space',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
}

/** `mod+shift+p` as macOS writes it: `⇧⌘P`. */
export function formatChord(keys: string): string {
  const chord = parseChord(keys)
  const key = MAC_KEY_SYMBOLS[chord.key] ?? chord.key.toUpperCase()
  return `${chord.ctrl ? '⌃' : ''}${chord.alt ? '⌥' : ''}${chord.shift ? '⇧' : ''}${chord.mod ? '⌘' : ''}${key}`
}

const ACCELERATOR_KEYS: Record<string, string> = {
  enter: 'Return',
  escape: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  tab: 'Tab',
  space: 'Space',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
}

/** `mod+shift+p` as Electron's menu writes it: `CmdOrCtrl+Shift+P`. */
export function toAccelerator(keys: string): string {
  const chord = parseChord(keys)
  const parts = [
    chord.mod && 'CmdOrCtrl',
    chord.ctrl && 'Ctrl',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    ACCELERATOR_KEYS[chord.key] ?? chord.key.toUpperCase(),
  ]
  return parts.filter((part) => part !== false).join('+')
}

const ARIA_KEYS: Record<string, string> = {
  enter: 'Enter',
  escape: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  tab: 'Tab',
  space: 'Space',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
}

/** `mod+shift+p` as `aria-keyshortcuts` wants it on macOS: `Meta+Shift+P`. */
export function toAriaKeys(keys: string): string {
  const chord = parseChord(keys)
  const parts = [
    chord.ctrl && 'Control',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    chord.mod && 'Meta',
    ARIA_KEYS[chord.key] ?? chord.key.toUpperCase(),
  ]
  return parts.filter((part) => part !== false).join('+')
}
