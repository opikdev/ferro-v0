import type { Project } from '@ferro/protocol'
import {
  ArrowDown01Icon,
  FolderAddIcon,
  FolderLibraryIcon,
  GitForkIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox'
import { ITEM } from '@/components/ui/dropdown-menu'
import { BAR_CHIP } from '@/features/threads/bar-chip'
import { NO_PROJECT, ownProjects } from '@/features/threads/compose-project'
import { NoProjectTile, ProjectTile } from '@/features/threads/project-tile'
import { chooseComposeProject, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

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
export function ProjectPicker({ project }: { project: Project | undefined }) {
  const projects = ownProjects(useThreads((state) => state.projects))
  const threads = useThreads((state) => state.threads)
  const [open, setOpen] = useState(false)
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
        <Icon icon={ArrowDown01Icon} />
      </ComboboxTrigger>
      <ComboboxContent placeholder="Find a project…" className="w-56">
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
        <div className="mt-1 flex flex-col border-t border-border p-0 pt-1">
          {ADD_WAYS.map(({ way, label, icon }) => (
            <button
              key={way}
              type="button"
              className={cn(ITEM, 'hover:bg-hover hover:text-foreground')}
              onClick={() => add(way)}
            >
              <Icon icon={icon} size="md" />
              {label}
            </button>
          ))}
        </div>
      </ComboboxContent>
    </Combobox>
  )
}
