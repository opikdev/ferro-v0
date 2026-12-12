import { useCallback, useState } from 'react'

import { ErrorBoundary } from '@/components/error-boundary'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Toaster } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Workspace } from './features/layout/workspace'
import { PaletteView } from './features/palette/palette-view'
import { AddProjectDialog } from './features/projects/add-project-dialog'
import { FolderDrop } from './features/projects/folder-drop'
import { SettingsView } from './features/settings/settings-view'
import { type SettingsPage, useSettings } from './features/settings/store'
import { useSetupChecks } from './features/setup/checks'
import { useFirstRun } from './features/setup/first-run'
import { SetupScreen } from './features/setup/setup-screen'
import { Sidebar, SidebarToggle } from './features/sidebar/sidebar'
import { pickedProject } from './features/threads/compose-project'
import { useThreads } from './features/threads/store'
import { WhatsNewDialog } from './features/updates/whats-new'

/** How long a pointer rests on a control before its tooltip shows. */
const TOOLTIP_DELAY_MS = 400

export function App() {
  const settingsPage = useSettings((state) => state.page)
  useSetupChecks()

  return (
    <TooltipProvider delay={TOOLTIP_DELAY_MS}>
      <Toaster>
        <Workbench settingsPage={settingsPage} />
        <AddProjectDialog />
        <WhatsNewDialog />
        <FolderDrop />
      </Toaster>
    </TooltipProvider>
  )
}

/** The app itself: sidebar, cards and the palette; on first run, only what's missing. */
function Workbench({ settingsPage }: { settingsPage: SettingsPage | null }) {
  const firstRun = useFirstRun()
  const composeProject = useThreads((state) => pickedProject(state.composeProject))
  // Coming from the first run, the workspace slides in rather than appearing.
  const [arrived, setArrived] = useState(false)
  const { leave } = firstRun
  const leaveFirstRun = useCallback(() => {
    leave()
    setArrived(true)
  }, [leave])

  if (firstRun.showing) {
    return (
      <div className="flex h-full flex-col">
        <div className="h-10 flex-none drag-region" />
        <DaemonNotice />
        <main aria-label="Setup" className="flex min-h-0 flex-1 flex-col">
          <ScrollArea fade className="flex-1">
            <div className="flex min-h-full flex-col items-center justify-center-safe p-6">
              <ErrorBoundary what="Setup">
                <SetupScreen
                  step={firstRun.step}
                  needsProject={firstRun.needsProject}
                  project={composeProject}
                  onDone={leaveFirstRun}
                />
              </ErrorBoundary>
            </div>
          </ScrollArea>
        </main>
        <PaletteView />
      </div>
    )
  }

  return (
    <>
      <div
        className={cn(
          'flex h-full p-1.5',
          arrived && 'animate-in duration-500 fade-in-0 slide-in-from-bottom-2',
        )}
      >
        <ErrorBoundary what="The sidebar">
          <Sidebar />
        </ErrorBoundary>
        <div className="flex min-w-0 flex-1 flex-col">
          <DaemonNotice />
          <ErrorBoundary what={settingsPage ? 'Settings' : 'Ferro'}>
            {settingsPage ? <SettingsView page={settingsPage} /> : <Workspace />}
          </ErrorBoundary>
        </div>
      </div>
      <SidebarToggle />
      <PaletteView />
    </>
  )
}
