import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { app, BrowserWindow, ipcMain } from 'electron'

import { IpcChannel } from '../shared/api'
import { keyOverrides, readOverrides, setKeyOverrides } from '../shared/keymap'
import { setAppMenu } from './menu'

/** The keys the user chose, beside the window state in userData. */
const FILE = 'keybindings.json'

function filePath(): string {
  return join(app.getPath('userData'), FILE)
}

/** Reads the user's keys before the menu is built. */
export function loadKeybindings(): void {
  try {
    setKeyOverrides(readOverrides(JSON.parse(readFileSync(filePath(), 'utf8'))))
  } catch {
    // No keys chosen yet, or a damaged file: the commands' own keys stand.
    setKeyOverrides({})
  }
}

/** Lets windows read and change the keys; a change rebuilds the menu and reaches every window. */
export function registerKeybindings(): void {
  ipcMain.handle(IpcChannel.keybindings, () => keyOverrides())
  ipcMain.handle(IpcChannel.setKeybindings, async (_event, asked: unknown) => {
    const overrides = readOverrides(asked)
    await writeFile(filePath(), `${JSON.stringify(overrides, null, 2)}\n`)
    setKeyOverrides(overrides)
    setAppMenu()
    for (const window of BrowserWindow.getAllWindows())
      window.webContents.send(IpcChannel.keybindingsChanged, overrides)
  })
}
