import { registerLayoutCommands } from '@/features/layout/layout-commands'
import { useLayout } from '@/features/layout/store'
import { showError, showInfo } from '@/features/notices/show'
import { openNextWaiting, togglePalette, togglePaletteWith } from '@/features/palette/store'
import { openAddProject } from '@/features/projects/store'
import { closeSettings, openSettings, useSettings } from '@/features/settings/store'
import { openAdjacent } from '@/features/sidebar/act'
import { toggleSidebar } from '@/features/sidebar/store'
import { newThread } from '@/features/threads/store'
import { checkForUpdates, restartToUpdate, useUpdates } from '@/features/updates/store'

import { registerCommand } from './registry'

/** ⌘P searches files, as in code editors. */
const FILE_PREFIX = '@file '

/** A manual check always answers, even when there is nothing new. */
function checkForUpdatesAndSay(): void {
  const { status } = useUpdates.getState()
  switch (status.state) {
    case 'off':
      showInfo('This build doesn’t update itself', 'Development builds update from source.')
      return
    case 'ready':
      restartToUpdate()
      return
    case 'downloading':
      showInfo('An update is downloading', `${status.percent}% so far.`)
      return
    case 'idle':
    case 'checking':
    case 'failed': {
      checkForUpdates()
      const stop = useUpdates.subscribe(({ status: next }) => {
        if (next.state === 'checking') return
        stop()
        if (next.state === 'idle') showInfo('Ferro is up to date')
        if (next.state === 'downloading')
          showInfo('Downloading an update', 'Restart when it’s ready.')
        if (next.state === 'failed') showError('Couldn’t check for updates', next.message)
      })
    }
  }
}

/** The commands that work everywhere; views add their own with `useCommand`. */
export function registerAppCommands(): () => void {
  const stops = [
    registerCommand('newThread', { run: newThread }),
    registerCommand('addProject', { run: () => openAddProject() }),
    registerCommand('closeTab', {
      run: () => {
        if (useSettings.getState().page !== null) closeSettings()
        else useLayout.getState().closeFocusedTab()
      },
    }),
    registerCommand('settings', {
      run: () => (useSettings.getState().page === null ? openSettings() : closeSettings()),
    }),
    registerCommand('checkForUpdates', { run: checkForUpdatesAndSay }),
    registerCommand('palette', { run: togglePalette }),
    registerCommand('quickOpen', { run: () => togglePaletteWith(FILE_PREFIX) }),
    registerCommand('toggleSidebar', { run: toggleSidebar }),
    registerCommand('nextNeedsYou', { run: openNextWaiting }),
    registerCommand('previousThread', { run: () => openAdjacent(-1) }),
    registerCommand('nextThread', { run: () => openAdjacent(1) }),
    registerCommand('keyboardShortcuts', { run: () => openSettings('keyboard') }),
    registerLayoutCommands(),
  ]
  return () => {
    for (const stop of stops) stop()
  }
}
