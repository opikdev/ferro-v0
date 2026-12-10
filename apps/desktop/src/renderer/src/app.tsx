import { useEffect } from 'react'

import { ErrorBoundary } from '@/components/error-boundary'
import { TooltipProvider } from '@/components/ui/tooltip'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Workspace } from './features/layout/workspace'
import { ToastView } from './features/notifications/toast-view'
import { PaletteView } from './features/palette/palette-view'
import { openNextWaiting, togglePalette } from './features/palette/store'
import { SettingsView } from './features/settings/settings-view'
import { openSettings, useSettings } from './features/settings/store'
import { Sidebar, SidebarToggle } from './features/sidebar/sidebar'
import { ErrorNotice } from './features/threads/error-notice'
import { NewThread } from './features/threads/new-thread'
import { newThread, useThreads } from './features/threads/store'

export function App() {
  const composing = useThreads((state) => state.composing)
  const settingsPage = useSettings((state) => state.page)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        newThread()
      }
      if (event.metaKey && event.key === ',') {
        event.preventDefault()
        openSettings()
      }
      // A terminal keeps ⌘K, which clears it there.
      if (event.metaKey && event.key.toLowerCase() === 'k' && !inTerminal(event.target)) {
        event.preventDefault()
        togglePalette()
      }
      if (event.metaKey && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        openNextWaiting()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-full p-1.5">
        <Sidebar />
        <ErrorBoundary what="Ferro">
          {settingsPage ? (
            <SettingsView page={settingsPage} />
          ) : composing ? (
            <NewThread />
          ) : (
            <Workspace />
          )}
        </ErrorBoundary>
      </div>
      <SidebarToggle />
      <PaletteView />
      <ToastView />
      <ErrorNotice />
      <DaemonNotice />
    </TooltipProvider>
  )
}

function inTerminal(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.xterm') !== null
}
