import { TooltipProvider } from '@/components/ui/tooltip'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Workspace } from './features/layout/workspace'
import { Sidebar, SidebarToggle } from './features/sidebar/sidebar'

export function App() {
  return (
    <TooltipProvider delay={400}>
      <div className="flex h-full p-1.5">
        <Sidebar />
        <Workspace />
      </div>
      <SidebarToggle />
      <DaemonNotice />
    </TooltipProvider>
  )
}
