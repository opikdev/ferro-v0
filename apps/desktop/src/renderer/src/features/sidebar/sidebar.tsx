import { LayoutAlignLeftIcon, LayoutLeftIcon } from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'
import { cn } from '@/lib/utils'

import { toggleSidebar, useSidebarShown } from './store'

/** Slides away to the left; its content keeps its width so nothing reflows as it goes. */
export function Sidebar() {
  const shown = useSidebarShown()

  return (
    <div
      inert={!shown}
      className={cn(
        'flex flex-none justify-end overflow-hidden transition-[width,margin] duration-200 ease-out-quint motion-reduce:transition-none',
        shown ? 'mr-1.5 w-[244px]' : 'mr-0 w-0',
      )}
    >
      <nav
        aria-label="Sidebar"
        className="flex w-[244px] flex-none flex-col overflow-hidden rounded-lg bg-card"
      >
        <div className="h-10 flex-none drag-region" />
        <section aria-labelledby="sidebar-projects" className="px-2">
          <h2
            id="sidebar-projects"
            className="flex h-7 items-center px-2 text-xs text-muted-foreground"
          >
            Projects
          </h2>
          <p className="px-2 pt-1 text-subtle-foreground">No projects yet</p>
          <p className="px-2 text-muted-foreground">Projects you add show here.</p>
        </section>
      </nav>
    </div>
  )
}

/** Just right of the traffic lights and centred on them. */
const TOGGLE_LEFT_PX = 86
const TOGGLE_TOP_PX = 12

/**
 * Rendered after every drag region: Chromium lets a later drag region override an earlier
 * no-drag one, which would swallow real clicks on the toggle.
 */
export function SidebarToggle() {
  const shown = useSidebarShown()

  return (
    <div className="fixed z-10 no-drag-region" style={{ left: TOGGLE_LEFT_PX, top: TOGGLE_TOP_PX }}>
      <IconAction
        icon={shown ? LayoutLeftIcon : LayoutAlignLeftIcon}
        label={shown ? 'Hide sidebar' : 'Show sidebar'}
        onClick={toggleSidebar}
      />
    </div>
  )
}
