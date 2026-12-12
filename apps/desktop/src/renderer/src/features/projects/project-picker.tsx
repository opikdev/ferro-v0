import type { Project } from '@ferro/protocol'
import {
  FolderAddIcon,
  FolderLibraryIcon,
  GitForkIcon,
  Search01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox'
import { InputGroupAddon } from '@/components/ui/input-group'
import { Separator } from '@/components/ui/separator'
import { BAR_CHIP } from '@/features/threads/bar-chip'
import { NO_PROJECT, ownProjects } from '@/features/threads/compose-project'
import { NoProjectTile, ProjectTile } from '@/features/threads/project-tile'
import { chooseComposeProject, useThreads } from '@/features/threads/store'

import { type AddWay, chooseAndAdd, openAddProject } from './store'

const NO_PROJECT_NAME = 'No project'

const ADD_WAYS: { way: AddWay; label: string; icon: IconSvgElement }[] = [
  { way: 'folder', label: 'Open folder…', icon: FolderAddIcon },
  { way: 'clone', label: 'Clone…', icon: GitForkIcon },
  { way: 'new', label: 'New project…', icon: FolderLibraryIcon },
]

/** The folder a project sits in, shown only to tell apart two projects of the same name. */
function parentName(path: string): string {
  return path.split('/').filter(Boolean).at(-2) ?? '/'
}

/**
 * Which project the next thread starts in: No project first, then the user's, most recently worked
 * in first, and ways to add one. `undefined` is No project.
 */
/** The search sits as a bare row over the list, ruled off below. */
const SEARCH_ROW =
  'h-8 flex-none gap-2 rounded-none border-0 border-b border-border bg-transparent px-2.5 pb-1 shadow-none dark:bg-transparent has-[[data-slot=input-group-control]:focus-visible]:[&:not(:has([popover]_[data-slot=input-group-control]:focus-visible))]:border-border has-[[data-slot=input-group-control]:focus-visible]:[&:not(:has([popover]_[data-slot=input-group-control]:focus-visible))]:ring-0 *:data-[slot=input-group-control]:h-7 *:data-[slot=input-group-control]:p-0 *:data-[slot=input-group-control]:text-[13px] *:data-[slot=input-group-control]:placeholder:text-faint [&>[data-align=inline-end]:empty]:hidden'

export function ProjectPicker({ project }: { project: Project | undefined }) {
  const projects = ownProjects(useThreads((state) => state.projects))
  const threads = useThreads((state) => state.threads)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const lastWorked = (id: string) =>
    Math.max(0, ...threads.filter((each) => each.project === id).map((each) => each.createdAt))
  const ordered = projects.toSorted((a, b) => lastWorked(b.id) - lastWorked(a.id))
  const add = (way: AddWay) => {
    setOpen(false)
    if (way === 'folder') void chooseAndAdd()
    else openAddProject(way)
  }
  return (
    <Combobox
      autoHighlight
      open={open}
      inputValue={query}
      onInputValueChange={setQuery}
      onOpenChange={setOpen}
      items={[NO_PROJECT, ...ordered.map((each) => each.id)]}
      value={project?.id ?? NO_PROJECT}
      itemToStringLabel={(id: string) =>
        id === NO_PROJECT ? NO_PROJECT_NAME : (projects.find((each) => each.id === id)?.name ?? '')
      }
      onValueChange={(next) => {
        if (next) chooseComposeProject(next)
      }}
    >
      <ComboboxTrigger aria-label="Project" className={BAR_CHIP}>
        {project ? <ProjectTile project={project} small /> : <NoProjectTile small />}
        {project?.name ?? NO_PROJECT_NAME}
      </ComboboxTrigger>
      <ComboboxContent className="w-56">
        <ComboboxInput showTrigger={false} placeholder="Find a project…" className={SEARCH_ROW}>
          <InputGroupAddon align="inline-start" className="order-first p-0 text-muted-foreground">
            <Icon icon={Search01Icon} />
          </InputGroupAddon>
          {query !== '' && (
            <InputGroupAddon align="inline-end" className="-mr-1 p-0">
              <ClearButton onClear={() => setQuery('')} />
            </InputGroupAddon>
          )}
        </ComboboxInput>
        <ComboboxEmpty>No project matches.</ComboboxEmpty>
        <ComboboxList>
          {(id: string) => {
            if (id === NO_PROJECT) {
              return (
                <ComboboxItem key={id} value={id}>
                  <NoProjectTile small />
                  <span className="truncate">{NO_PROJECT_NAME}</span>
                </ComboboxItem>
              )
            }
            const each = projects.find((candidate) => candidate.id === id)
            if (!each) return null
            return (
              <ComboboxItem key={id} value={id}>
                <ProjectTile project={each} small />
                <span className="truncate">{each.name}</span>
                {projects.some((other) => other.id !== each.id && other.name === each.name) && (
                  <span className="truncate text-[11.5px] text-faint">{parentName(each.path)}</span>
                )}
                {each.missing && <span className="text-[11.5px] text-attention">Moved</span>}
                {each.trust === 'review' && (
                  <span className="text-[11.5px] text-faint">Not trusted</span>
                )}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
        <Separator className="mt-1" />
        <div className="flex flex-col pt-1">
          {ADD_WAYS.map(({ way, label, icon }) => (
            <Button
              key={way}
              variant="ghost"
              className="h-8 justify-start gap-2.5 px-2.5 text-[13px] font-normal text-subtle-foreground hover:text-foreground"
              onClick={() => add(way)}
            >
              <Icon icon={icon} size="md" />
              {label}
            </Button>
          ))}
        </div>
      </ComboboxContent>
    </Combobox>
  )
}
