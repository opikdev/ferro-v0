import {
  LayoutAlignLeftIcon,
  LayoutLeftIcon,
  PencilEdit02Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'
import { SidebarHeader } from '@/components/ui/sidebar'
import { useEscape } from '@/features/commands/escape'
import { runCommand } from '@/features/commands/registry'
import { SettingsNav, SidebarFoot } from '@/features/settings/sidebar-parts'
import { useSettings } from '@/features/settings/store'
import { newThread } from '@/features/threads/store'
import { useUpdates } from '@/features/updates/store'
import { UpdateAction, UpdatePill } from '@/features/updates/update-pill'
import { cn } from '@/lib/utils'

import { ArchivedList } from './archived-list'
import { BulkBar } from './bulk-bar'
import { SIDEBAR_CARD } from './card'
import { DeleteDialog } from './delete-dialog'
import { FilterMenu } from './filter-menu'
import { toggleSidebar, useSidebarShown, useSidebarUi } from './store'
import { ThreadList } from './thread-list'

const SIDEBAR_WIDTH = 'w-[244px]'

/**
 * Slides away to the left; its content keeps its width so nothing reflows as it goes. In a narrow
 * window it floats over the cards instead, and closes once a thread is picked.
 */
export function Sidebar() {
  const shown = useSidebarShown()
  const narrow = useSidebarUi((ui) => ui.narrow)
  const overlayOpen = useSidebarUi((ui) => ui.overlayOpen)
  useEscape(() => useSidebarUi.setState({ overlayOpen: false }), narrow && overlayOpen)

  if (narrow) {
    return (
      <>
        {overlayOpen && (
          <button
            type="button"
            aria-label="Close the sidebar"
            tabIndex={-1}
            onClick={() => useSidebarUi.setState({ overlayOpen: false })}
            className="fixed inset-0 z-dialog cursor-default"
          />
        )}
        <div
          inert={!overlayOpen}
          className={cn(
            'fixed top-1.5 bottom-1.5 left-1.5 z-dialog flex w-[260px] rounded-xl bg-background shadow-dialog transition-[translate,opacity] duration-(--duration-expand) ease-out-quint motion-reduce:transition-none',
            overlayOpen ? 'translate-x-0' : 'pointer-events-none -translate-x-[110%] opacity-0',
          )}
        >
          <SidebarPanel />
        </div>
        <DeleteDialog />
      </>
    )
  }
  return (
    <div
      inert={!shown}
      className={cn(
        'flex flex-none justify-end overflow-hidden transition-[width,margin] duration-(--duration-expand) ease-out-quint motion-reduce:transition-none',
        shown ? `mr-1.5 ${SIDEBAR_WIDTH}` : 'mr-0 w-0',
      )}
    >
      <div className={cn('flex flex-none', SIDEBAR_WIDTH)}>
        <SidebarPanel />
      </div>
      <DeleteDialog />
    </div>
  )
}

function SidebarPanel() {
  const settingsOpen = useSettings((state) => state.page !== null)
  const view = useSidebarUi((ui) => ui.view)

  return (
    <nav aria-label="Sidebar" className="flex min-w-0 flex-1 flex-col gap-1.5">
      <SidebarHeader
        className={cn(
          SIDEBAR_CARD,
          'h-10 flex-none flex-row items-center justify-end gap-0.5 py-0 drag-region',
        )}
      >
        {!settingsOpen && (
          <div className="flex gap-0.5 no-drag-region">
            <FilterMenu />
            <SearchAction />
            <NewThreadAction />
          </div>
        )}
      </SidebarHeader>
      {/* Kept mounted under Settings, so its scroll and focus are there on the way back. */}
      <div
        hidden={settingsOpen}
        // The archive is as tall as its rows, so the foot below fills the rest.
        className={cn('flex min-h-0 flex-col', view === 'archived' ? 'flex-[0_1_auto]' : 'flex-1')}
      >
        {view === 'archived' ? <ArchivedList /> : <ThreadList />}
      </div>
      {settingsOpen && (
        <div
          className={cn(
            SIDEBAR_CARD,
            'flex min-h-0 flex-1 flex-col justify-between overflow-auto p-2',
          )}
        >
          <SettingsNav />
          <UpdatePill />
        </div>
      )}
      {/* The thread list holds its own nav card, so it can grow into space the groups leave. */}
      {!settingsOpen && view === 'archived' && <BulkBar />}
      {!settingsOpen && view === 'archived' && <SidebarFoot className="flex-1" />}
    </nav>
  )
}

function SearchAction() {
  return (
    <IconAction
      icon={Search01Icon}
      label="Search"
      command="palette"
      onClick={() => runCommand('palette')}
    />
  )
}

function NewThreadAction() {
  return (
    <IconAction
      icon={PencilEdit02Icon}
      label="New thread"
      command="newThread"
      onClick={() => newThread()}
    />
  )
}

/** Just right of the traffic lights and centred on them. */
const TOGGLE_LEFT = 'calc(var(--lights-width) + 12px)'
const TOGGLE_TOP_PX = 12

/**
 * Rendered after every drag region: Chromium lets a later drag region override an earlier
 * no-drag one, which would swallow real clicks on the toggle. With the sidebar away, Search and
 * New thread come out here too, so they're never more than a click away.
 */
export function SidebarToggle() {
  const shown = useSidebarShown()
  const narrow = useSidebarUi((ui) => ui.narrow)
  const overlayOpen = useSidebarUi((ui) => ui.overlayOpen)
  const away = narrow ? !overlayOpen : !shown
  const update = useUpdates((state) => state.status)

  return (
    <div
      // Above the narrow overlay too, so the toggle that opened it also closes it.
      className={cn(
        'fixed flex gap-0.5 no-drag-region',
        narrow && overlayOpen ? 'z-popover' : 'z-toggle',
      )}
      style={{ left: TOGGLE_LEFT, top: TOGGLE_TOP_PX }}
    >
      <IconAction
        icon={away ? LayoutAlignLeftIcon : LayoutLeftIcon}
        label={away ? 'Show sidebar' : 'Hide sidebar'}
        command="toggleSidebar"
        onClick={toggleSidebar}
      />
      {away && (
        <>
          <SearchAction />
          <NewThreadAction />
          <UpdateAction status={update} />
        </>
      )}
    </div>
  )
}
