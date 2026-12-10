import { ErrorBoundary } from '@/components/error-boundary'
import { Toaster } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Workspace } from './features/layout/workspace'
import { PaletteView } from './features/palette/palette-view'
import { SettingsView } from './features/settings/settings-view'
import { useSettings } from './features/settings/store'
import { Sidebar, SidebarToggle } from './features/sidebar/sidebar'
import { NewThread } from './features/threads/new-thread'
import { useThreads } from './features/threads/store'

/** How long a pointer rests on a control before its tooltip shows. */
const TOOLTIP_DELAY_MS = 400

export function App() {
  const composing = useThreads((state) => state.composing)
  const settingsPage = useSettings((state) => state.page)

  return (
    <TooltipProvider delay={TOOLTIP_DELAY_MS}>
      <Toaster>
        <div className="flex h-full p-1.5">
          <ErrorBoundary what="The sidebar">
            <Sidebar />
          </ErrorBoundary>
          <div className="flex min-w-0 flex-1 flex-col">
            <DaemonNotice />
            <ErrorBoundary what={settingsPage ? 'Settings' : 'Ferro'}>
              {settingsPage ? (
                <SettingsView page={settingsPage} />
              ) : composing ? (
                <NewThread />
              ) : (
                <Workspace />
              )}
            </ErrorBoundary>
          </div>
        </div>
        <SidebarToggle />
        <PaletteView />
      </Toaster>
    </TooltipProvider>
  )
}
