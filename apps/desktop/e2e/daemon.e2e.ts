import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  _electron as electron,
  type ElectronApplication,
  expect,
  type Page,
  test,
} from '@playwright/test'

import type { DaemonStatus, FerroApi } from '../src/shared/api'

// Runs inside the page, where the preload exposes the API.
declare const window: { readonly ferro: FerroApi }

// Launching the app folder, not its entry file, keeps the app path the dev build expects.
const APP_DIR = join(import.meta.dirname, '..')
const STATUS_TIMEOUT_MS = 15_000

let home: string
let app: ElectronApplication

test.beforeEach(async () => {
  // A short path: macOS caps unix socket paths at 104 bytes.
  home = await mkdtemp(join(tmpdir(), 'ferro-e2e-'))
  app = await electron.launch({ args: [APP_DIR], env: { ...process.env, FERRO_HOME: home } })
})

test.afterEach(async () => {
  await app.close()
  // ferrod outlives the app by design, so stop the one this test started.
  const pid = Number(await readFile(join(home, 'ferrod.pid'), 'utf8').catch(() => ''))
  if (pid > 0) process.kill(pid)
  await rm(home, { recursive: true, force: true })
})

async function status(page: Page): Promise<DaemonStatus> {
  return page.evaluate(() => window.ferro.daemon.status())
}

async function connectedPid(page: Page, other?: number): Promise<number> {
  let pid: number | undefined
  await expect
    .poll(
      async () => {
        const current = await status(page)
        pid = current.state === 'connected' ? current.pid : undefined
        return pid !== undefined && pid !== other
      },
      { timeout: STATUS_TIMEOUT_MS },
    )
    .toBe(true)
  if (pid === undefined) throw new Error('ferrod never connected')
  return pid
}

test('starts ferrod and connects to it', async () => {
  const page = await app.firstWindow()

  const pid = await connectedPid(page)

  expect(pid).toBeGreaterThan(0)
  // With no threads yet, the window opens on starting one.
  await expect(page.getByRole('region', { name: 'New thread' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('restarts ferrod when it dies', async () => {
  const page = await app.firstWindow()
  const first = await connectedPid(page)

  process.kill(first)

  expect(await connectedPid(page, first)).not.toBe(first)
})

test('keeps ferrod across a closed and reopened window', async () => {
  const page = await app.firstWindow()
  const pid = await connectedPid(page)

  await page.close()
  const [reopened] = await Promise.all([
    app.waitForEvent('window'),
    app.evaluate(({ app: electronApp }) => electronApp.emit('activate')),
  ])

  expect(await connectedPid(reopened)).toBe(pid)
})
