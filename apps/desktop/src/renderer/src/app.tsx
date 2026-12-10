import { useState } from 'react'

import { TooltipProvider } from '@/components/ui/tooltip'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Sidebar } from './features/sidebar/sidebar'

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-full gap-1.5 p-1.5">
        <Sidebar open={sidebarOpen} onToggle={() => setSidebarOpen((open) => !open)} />
        <main className="bg-card flex-1 rounded-lg" />
      </div>
      <DaemonNotice />
    </TooltipProvider>
  )
}
