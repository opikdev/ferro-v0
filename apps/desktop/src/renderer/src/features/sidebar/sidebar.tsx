import { LayoutAlignLeftIcon, LayoutLeftIcon } from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'

import { useSidebar } from './store'

/** The traffic lights sit at the window's top-left; the toggle sits just right of them. */
const TOGGLE_LEFT_PX = 86

export function Sidebar() {
  const open = useSidebar((sidebar) => sidebar.open)
  const toggle = useSidebar((sidebar) => sidebar.toggle)
  const label = open ? 'Hide sidebar' : 'Show sidebar'

  return (
    <>
      <div
        className="fixed top-3 z-10 flex items-center gap-0.5 no-drag-region"
        style={{ left: TOGGLE_LEFT_PX }}
      >
        <IconAction
          icon={open ? LayoutLeftIcon : LayoutAlignLeftIcon}
          label={label}
          onClick={toggle}
        />
      </div>
      {open && (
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
      )}
    </>
  )
}
