import { SidebarLeftIcon } from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon-action'
import { cn } from '@/lib/utils'

/** Leaves room for the window's traffic lights, which sit in this top-left corner. */
const TRAFFIC_LIGHTS_INSET = 'pl-[78px]'

interface SidebarProps {
  open: boolean
  onToggle: () => void
}

export function Sidebar({ open, onToggle }: SidebarProps) {
  const toggle = (
    <IconAction
      icon={SidebarLeftIcon}
      label={open ? 'Hide sidebar' : 'Show sidebar'}
      onClick={onToggle}
      className="no-drag-region"
    />
  )

  if (!open) {
    return (
      <nav
        aria-label="Sidebar"
        className="flex w-[76px] flex-none flex-col items-end pt-2 drag-region"
      >
        <div className="h-9" />
        {toggle}
      </nav>
    )
  }

  return (
    <nav
      aria-label="Sidebar"
      className="flex w-[244px] flex-none flex-col overflow-hidden rounded-lg bg-card"
    >
      <div
        className={cn(
          'flex h-11 flex-none items-center justify-end pr-2 drag-region',
          TRAFFIC_LIGHTS_INSET,
        )}
      >
        {toggle}
      </div>
      <section aria-labelledby="sidebar-projects" className="px-2 pt-1">
        <h2
          id="sidebar-projects"
          className="flex h-[26px] items-center px-2 text-xs text-muted-foreground"
        >
          Projects
        </h2>
        <p className="px-2 py-1 text-muted-foreground">No projects yet</p>
      </section>
    </nav>
  )
}
