import { describe, expect, it, vi } from 'vitest'

import { menuTemplate, titleCase } from './menu'

vi.mock('electron', () => ({ app: { name: 'Ferro' }, BrowserWindow: {}, Menu: {} }))
vi.mock('electron-updater', () => ({ default: { autoUpdater: {} } }))

function labels(build: Parameters<typeof menuTemplate>[0]): string[] {
  return menuTemplate(build).flatMap((menu) =>
    Array.isArray(menu.submenu) ? menu.submenu.map((item) => item.label ?? item.role ?? '') : [],
  )
}

describe('titleCase', () => {
  it('capitalizes words as macOS menus do, keeping minor words low', () => {
    expect(titleCase('Check for updates…')).toBe('Check for Updates…')
    expect(titleCase('Next thread that needs you')).toBe('Next Thread That Needs You')
    expect(titleCase('Go to the board')).toBe('Go to the Board')
  })
})

describe('menuTemplate', () => {
  it('shows Check for Updates only in a build that updates itself', () => {
    expect(labels({ dev: false, updates: true })).toContain('Check for Updates…')
    expect(labels({ dev: false, updates: false })).not.toContain('Check for Updates…')
  })

  it('keeps reload and developer tools to dev builds', () => {
    expect(labels({ dev: true, updates: false })).toContain('toggleDevTools')
    expect(labels({ dev: false, updates: false })).not.toContain('toggleDevTools')
  })
})
