import { useEffect } from 'react'

import { ErrorBoundary } from '@/components/error-boundary'
import { TooltipProvider } from '@/components/ui/tooltip'

import { DaemonNotice } from './features/daemon/daemon-notice'
import { Workspace } from './features/layout/workspace'
import { Sidebar, SidebarToggle } from './features/sidebar/sidebar'
import { ErrorNotice } from './features/threads/error-notice'
import { NewThread } from './features/threads/new-thread'
import { newThread, useThreads } from './features/threads/store'

export function App() {
  const composing = useThreads((state) => state.composing)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        newThread()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-full p-1.5">
        <Sidebar />
        <ErrorBoundary what="Ferro">{composing ? <NewThread /> : <Workspace />}</ErrorBoundary>
      </div>
      <SidebarToggle />
      <ErrorNotice />
      <DaemonNotice />
    </TooltipProvider>
  )
}
