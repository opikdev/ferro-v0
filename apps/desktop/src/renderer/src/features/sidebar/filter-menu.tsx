import type { ProjectId, Provider } from '@ferro/protocol'
import { FilterHorizontalIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { PROVIDER_NAMES } from '@/features/providers/names'
import { ProjectTile } from '@/features/threads/project-tile'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { isFiltered } from './order'
import { clearFilter, showView, type SidebarView, useSidebar, useSidebarUi } from './store'

function isView(value: unknown): value is SidebarView {
  return value === 'active' || value === 'archived'
}

function toggle<T>(list: readonly T[], item: T, hidden: boolean): T[] {
  return hidden
    ? [...list.filter((each) => each !== item), item]
    : list.filter((each) => each !== item)
}

/** Narrows the list by project and agent, or switches to the archived threads. */
export function FilterMenu() {
  const projects = useThreads((state) => state.projects)
  const threads = useThreads((state) => state.threads)
  const providers = [...new Set(threads.map((thread) => thread.provider))]
  const hiddenProjects = useSidebar((sidebar) => sidebar.hiddenProjects)
  const hiddenProviders = useSidebar((sidebar) => sidebar.hiddenProviders)
  const view = useSidebarUi((ui) => ui.view)
  const filtered = isFiltered({ hiddenProjects, hiddenProviders }) || view === 'archived'
  const label = filtered ? 'Filter (on)' : 'Filter'

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={label}
                  className={cn('relative', filtered && 'text-primary')}
                />
              }
            />
          }
        >
          <Icon icon={FilterHorizontalIcon} />
          {filtered && (
            <span
              aria-hidden
              className="absolute top-1.5 right-1.5 size-1.25 rounded-full bg-primary"
            />
          )}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={view}
            onValueChange={(next: unknown) => {
              if (isView(next)) showView(next)
            }}
          >
            <DropdownMenuRadioItem value="active" closeOnClick>
              Active threads
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="archived" closeOnClick>
              Archived
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {projects.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Projects</DropdownMenuLabel>
              {projects.map((project) => (
                <DropdownMenuCheckboxItem
                  key={project.id}
                  closeOnClick={false}
                  checked={!hiddenProjects.includes(project.id)}
                  onCheckedChange={(shown) => hideProject(project.id, !shown)}
                >
                  <ProjectTile project={project} small />
                  <span className="truncate">{project.name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {providers.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Providers</DropdownMenuLabel>
              {providers.map((provider) => (
                <DropdownMenuCheckboxItem
                  key={provider}
                  closeOnClick={false}
                  checked={!hiddenProviders.includes(provider)}
                  onCheckedChange={(shown) => hideProvider(provider, !shown)}
                >
                  {PROVIDER_NAMES[provider]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {isFiltered({ hiddenProjects, hiddenProviders }) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={clearFilter}>Clear filters</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function hideProject(project: ProjectId, hidden: boolean): void {
  useSidebar.setState((sidebar) => ({
    hiddenProjects: toggle(sidebar.hiddenProjects, project, hidden),
  }))
}

function hideProvider(provider: Provider, hidden: boolean): void {
  useSidebar.setState((sidebar) => ({
    hiddenProviders: toggle(sidebar.hiddenProviders, provider, hidden),
  }))
}

/** Says the list is narrowed, in words, so it never rests on the icon's colour alone. */
export function FilterNote() {
  const projects = useThreads((state) => state.projects.length)
  const hiddenProjects = useSidebar((sidebar) => sidebar.hiddenProjects.length)
  const hiddenProviders = useSidebar((sidebar) => sidebar.hiddenProviders)
  const parts = [
    hiddenProjects > 0 && `${projects - hiddenProjects} of ${projects} projects`,
    hiddenProviders.length > 0 &&
      `${hiddenProviders.map((provider) => PROVIDER_NAMES[provider]).join(', ')} hidden`,
  ].filter(Boolean)
  return (
    <p className="flex flex-none items-center gap-1 px-4 pb-1 text-[12px] text-faint">
      <span className="truncate">{parts.join(' · ')}</span>
      <span aria-hidden>·</span>
      <Button variant="link" size="xs" className="h-auto p-0 font-normal" onClick={clearFilter}>
        Clear
      </Button>
    </p>
  )
}
