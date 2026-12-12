import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { WebContents } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { IpcChannel } from '../shared/api'
import { unwatchFolder, WATCH_SETTLE_MS, watchFolder } from './watch'

/** FSEvents reports a change a little after it happens. */
const QUIET_MS = 1500

function fakeWindow() {
  const send = vi.fn<(channel: string, path: string) => void>()
  const window = {
    send,
    isDestroyed: () => false,
    once: vi.fn<() => void>(),
  } as unknown as WebContents
  return { window, send }
}

const folders: string[] = []
function folder(): string {
  const made = mkdtempSync(join(tmpdir(), 'ferro-watch-'))
  folders.push(made)
  return made
}

afterEach(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true })
})

describe('watchFolder', () => {
  it('tells the window once about a burst of changes', async () => {
    const { window, send } = fakeWindow()
    const path = folder()
    watchFolder(window, path)
    mkdirSync(join(path, 'src'))
    for (const name of ['a.ts', 'b.ts', 'c.ts']) writeFileSync(join(path, 'src', name), 'x')
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(IpcChannel.folderChanged, path), {
      timeout: QUIET_MS + WATCH_SETTLE_MS,
    })
    await new Promise((done) => setTimeout(done, WATCH_SETTLE_MS * 2))
    expect(send).toHaveBeenCalledTimes(1)
    unwatchFolder(window, path)
  })

  it('ignores installs and stops when unwatched', async () => {
    const { window, send } = fakeWindow()
    const path = folder()
    mkdirSync(join(path, 'node_modules', 'left-pad'), { recursive: true })
    // FSEvents would still report making the folders, from before the watch.
    await new Promise((done) => setTimeout(done, QUIET_MS))
    watchFolder(window, path)
    writeFileSync(join(path, 'node_modules', 'left-pad', 'index.js'), 'x')
    await new Promise((done) => setTimeout(done, QUIET_MS))
    unwatchFolder(window, path)
    writeFileSync(join(path, 'notes.txt'), 'x')
    await new Promise((done) => setTimeout(done, QUIET_MS))
    expect(send).not.toHaveBeenCalled()
  })

  it('leaves a missing folder alone', () => {
    const { window, send } = fakeWindow()
    expect(() => watchFolder(window, join(folder(), 'gone'))).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})
