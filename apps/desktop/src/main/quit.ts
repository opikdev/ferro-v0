import { app, BrowserWindow, dialog, type MessageBoxOptions } from 'electron'

import type { Daemon } from './daemon'

const KEEP_RUNNING = 0
const STOP = 1
const CANCEL = 2

/**
 * Asks before quitting while threads run. ferrod runs the agents, so by default they keep going
 * without the app and it catches up when opened again.
 */
export function askBeforeQuitting(daemon: Daemon): void {
  const quitIfDecided = async () => {
    if (!(await decide(daemon))) return
    decided = true
    await daemon.stop()
    app.quit()
  }
  app.on('before-quit', (event) => {
    if (decided) return
    event.preventDefault()
    quitIfDecided().catch((error: unknown) => {
      console.error('could not quit cleanly:', error)
      app.exit(1)
    })
  })
}

/** Set once quitting needs no more questions. */
let decided = false

/**
 * Restarting into a new version needs no question: agents run in ferrod and keep going, and the
 * new version catches up with them.
 */
export async function quitWithoutAsking(daemon: Daemon): Promise<void> {
  decided = true
  await daemon.stop()
}

/** Resolves `true` to go on quitting, having stopped the agents if that was the choice. */
async function decide(daemon: Daemon): Promise<boolean> {
  const running = await runningThreads(daemon)
  if (running === 0) return true
  const options: MessageBoxOptions = {
    type: 'question',
    message: running === 1 ? 'A thread is still running' : `${running} threads are still running`,
    detail:
      'Agents keep working in the background after you quit, and Ferro catches up when you open it again.',
    buttons: ['Keep running', 'Stop and quit', 'Cancel'],
    defaultId: KEEP_RUNNING,
    cancelId: CANCEL,
  }
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().at(0)
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options)
  if (response === CANCEL) return false
  if (response === STOP) await daemon.request('daemon.shutdown', null)
  return true
}

async function runningThreads(daemon: Daemon): Promise<number> {
  if (daemon.status.state !== 'connected') return 0
  const threads = await daemon.request('thread.list', null)
  return threads.filter((thread) => thread.state === 'running' || thread.state === 'needsYou')
    .length
}
