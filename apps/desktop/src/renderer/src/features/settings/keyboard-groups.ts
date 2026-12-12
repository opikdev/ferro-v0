import type { CommandId } from '../../../../shared/commands'

/** The commands the Keyboard page lists, by where they act. */
export const KEY_GROUPS: readonly { title: string; ids: readonly CommandId[] }[] = [
  {
    title: 'General',
    ids: [
      'palette',
      'quickOpen',
      'settings',
      'toggleSidebar',
      'find',
      'dictate',
      'addProject',
      'keyboardShortcuts',
      'checkForUpdates',
    ],
  },
  {
    title: 'Threads',
    ids: [
      'newThread',
      'nextNeedsYou',
      'previousThread',
      'nextThread',
      'previousMessage',
      'nextMessage',
    ],
  },
  {
    title: 'Cards and tabs',
    ids: [
      'toggleBeside',
      'showChanges',
      'showFiles',
      'showShell',
      'showDevServer',
      'showPreview',
      'showBoard',
      'newTab',
      'closeTab',
      'reopenTab',
      'previousTab',
      'nextTab',
      'lastUsedTab',
      'lastTab',
      'closeCard',
      'closeAllTools',
      'splitRight',
      'splitDown',
      'maximizeCard',
      'focusLeft',
      'focusRight',
      'focusUp',
      'focusDown',
      'moveTabLeft',
      'moveTabRight',
      'moveTabUp',
      'moveTabDown',
    ],
  },
  {
    title: 'Files and preview',
    ids: [
      'toggleWrap',
      'copyRelativePath',
      'refresh',
      'hardRefresh',
      'back',
      'forward',
      'focusAddress',
      'devtools',
    ],
  },
]

/** ⌘1 to ⌘8 pick a tab by place; they show as one fixed row rather than eight. */
export const NUMBERED_TABS: readonly CommandId[] = [
  'tab1',
  'tab2',
  'tab3',
  'tab4',
  'tab5',
  'tab6',
  'tab7',
  'tab8',
]
