import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'

import { IpcChannel } from '../shared/api'
import { COMMANDS, type CommandId, toAccelerator } from '../shared/commands'
import { keysOf } from '../shared/keymap'
import { canUpdate } from './updates'

/** Words macOS menus keep in lower case. */
const MINOR_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
])

/** Menus on macOS are in title case: "Check for Updates…". */
export function titleCase(label: string): string {
  return label
    .split(' ')
    .map((word, index) =>
      index > 0 && MINOR_WORDS.has(word)
        ? word
        : word.replace(/^./, (first) => first.toUpperCase()),
    )
    .join(' ')
}

function send(command: CommandId): void {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().at(0)
  window?.webContents.send(IpcChannel.commandRun, command)
}

/**
 * The window runs the command, not the menu: the key is only shown here, so it still reaches the
 * page, where a focused terminal or field can keep it.
 */
function commandItem(id: CommandId): MenuItemConstructorOptions {
  const [keys] = keysOf(id)
  return {
    label: titleCase(COMMANDS[id].label),
    ...(keys && { accelerator: toAccelerator(keys), registerAccelerator: false }),
    click: () => send(id),
  }
}

/** What this build can do, which decides the items it shows. */
export interface MenuBuild {
  dev: boolean
  updates: boolean
}

export function menuTemplate({ dev, updates }: MenuBuild): MenuItemConstructorOptions[] {
  const separator = { type: 'separator' } as const
  return [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        ...(updates ? [commandItem('checkForUpdates')] : []),
        separator,
        commandItem('settings'),
        separator,
        { role: 'services' },
        separator,
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        separator,
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        commandItem('newThread'),
        commandItem('addProject'),
        separator,
        commandItem('newTab'),
        commandItem('reopenTab'),
        separator,
        commandItem('closeTab'),
        commandItem('closeCard'),
        commandItem('closeAllTools'),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        commandItem('toggleSidebar'),
        commandItem('palette'),
        commandItem('quickOpen'),
        separator,
        commandItem('toggleBeside'),
        separator,
        commandItem('showChanges'),
        commandItem('showFiles'),
        commandItem('showShell'),
        commandItem('showDevServer'),
        commandItem('showPreview'),
        commandItem('showBoard'),
        separator,
        commandItem('splitRight'),
        commandItem('splitDown'),
        commandItem('maximizeCard'),
        separator,
        commandItem('refresh'),
        commandItem('toggleWrap'),
        separator,
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        separator,
        { role: 'togglefullscreen' },
        ...(dev
          ? [
              separator,
              { role: 'reload', accelerator: 'Alt+CmdOrCtrl+R' } as const,
              { role: 'toggleDevTools' } as const,
            ]
          : []),
      ],
    },
    {
      label: 'Go',
      submenu: [
        commandItem('nextNeedsYou'),
        separator,
        commandItem('previousThread'),
        commandItem('nextThread'),
        separator,
        commandItem('find'),
        commandItem('previousMessage'),
        commandItem('nextMessage'),
      ],
    },
    { role: 'windowMenu' },
    { role: 'help', submenu: [commandItem('keyboardShortcuts')] },
  ]
}

/** Replaces Electron's default menu, whose Reload and DevTools must not ship. */
export function setAppMenu(): void {
  app.setAboutPanelOptions({ applicationName: app.name, applicationVersion: app.getVersion() })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(menuTemplate({ dev: !app.isPackaged, updates: canUpdate() })),
  )
}
