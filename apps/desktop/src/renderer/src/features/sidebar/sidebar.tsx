import { LayoutAlignLeftIcon, LayoutLeftIcon, PencilEdit02Icon } from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'
import { SettingsNav, SidebarFoot } from '@/features/settings/sidebar-parts'
import { useSettings } from '@/features/settings/store'
import { newThread } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { toggleSidebar, useSidebarShown } from './store'
import { ThreadList } from './thread-list'

/** Slides away to the left; its content keeps its width so nothing reflows as it goes. */
export function Sidebar() {
  const shown = useSidebarShown()
  const settingsOpen = useSettings((state) => state.page !== null)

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
        className="flex w-[244px] flex-none flex-col overflow-hidden rounded-xl bg-card"
      >
        <div className="h-10 flex-none drag-region" />
        <div className="min-h-0 flex-1 overflow-auto px-2 pt-0.5 pb-2">
          {settingsOpen ? <SettingsNav /> : <ThreadList />}
        </div>
        {!settingsOpen && <SidebarFoot />}
      </nav>
    </div>
  )
}

/** Just right of the traffic lights and centred on them. */
const TOGGLE_LEFT = 'calc(var(--lights-width) + 12px)'
const TOGGLE_TOP_PX = 12

/**
 * Rendered after every drag region: Chromium lets a later drag region override an earlier
 * no-drag one, which would swallow real clicks on the toggle.
 */
export function SidebarToggle() {
  const shown = useSidebarShown()

  return (
    <div
      className="fixed z-toggle flex gap-0.5 no-drag-region"
      style={{ left: TOGGLE_LEFT, top: TOGGLE_TOP_PX }}
    >
      <IconAction
        icon={shown ? LayoutLeftIcon : LayoutAlignLeftIcon}
        label={shown ? 'Hide sidebar' : 'Show sidebar'}
        command="toggleSidebar"
        onClick={toggleSidebar}
      />
      {shown && (
        <IconAction
          icon={PencilEdit02Icon}
          label="New thread"
          command="newThread"
          onClick={newThread}
        />
      )}
    </div>
  )
}
