import { ErrorBoundary } from '@/components/error-boundary'
import { Toaster } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Workspace } from './features/layout/workspace'
import { PaletteView } from './features/palette/palette-view'
import { AddProjectDialog } from './features/projects/add-project-dialog'
import { FolderDrop } from './features/projects/folder-drop'
import { SettingsView } from './features/settings/settings-view'
import { type SettingsPage, useSettings } from './features/settings/store'
import { useSetupChecks } from './features/setup/checks'
import { Sidebar, SidebarToggle } from './features/sidebar/sidebar'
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

/** The app itself: sidebar, cards and the palette. */
function Workbench({ settingsPage }: { settingsPage: SettingsPage | null }) {
  return (
    <>
      <div className="flex h-full p-1.5">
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
