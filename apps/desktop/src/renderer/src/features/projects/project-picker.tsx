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
import { ProjectTile } from '@/features/threads/project-tile'
import { chooseComposeProject, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { type AddWay, chooseAndAdd, openAddProject } from './store'

const ADD_WAYS: { way: AddWay; label: string; icon: IconSvgElement }[] = [
  { way: 'folder', label: 'Open folder…', icon: FolderAddIcon },
  { way: 'clone', label: 'Clone…', icon: GitForkIcon },
  { way: 'new', label: 'New project…', icon: FolderLibraryIcon },
]

/** The folder a project sits in, which tells apart two projects of the same name. */
function parentName(path: string): string {
  return path.split('/').filter(Boolean).at(-2) ?? '/'
}

/** Which project the next thread starts in, most recently worked in first, and ways to add one. */
export function ProjectPicker({ project }: { project: Project | undefined }) {
  const projects = useThreads((state) => state.projects)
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
      items={ordered.map((each) => each.id)}
      value={project?.id ?? null}
      itemToStringLabel={(id: string) => projects.find((each) => each.id === id)?.name ?? ''}
      onValueChange={(next) => {
        if (next) chooseComposeProject(next)
      }}
    >
      <ComboboxTrigger
        aria-label="Project"
        // With no project yet, it's the one thing to do before typing.
        className={cn(BAR_CHIP, !project && 'text-primary')}
      >
        {project ? (
          <>
            <ProjectTile project={project} small />
            {project.name}
          </>
        ) : (
          'Choose a project'
        )}
        <Icon icon={ArrowDown01Icon} />
      </ComboboxTrigger>
      <ComboboxContent placeholder="Find a project…">
        {projects.length > 0 && <ComboboxEmpty>No project matches.</ComboboxEmpty>}
        <ComboboxList>
          {(id: string) => {
            const each = projects.find((candidate) => candidate.id === id)
            if (!each) return null
            return (
              <ComboboxItem key={id} value={id}>
                <ProjectTile project={each} small />
                <span className="truncate">{each.name}</span>
                <span className="truncate text-[11.5px] text-faint">{parentName(each.path)}</span>
                {each.missing && <span className="text-[11.5px] text-attention">Moved</span>}
                {each.trust === 'review' && (
                  <span className="text-[11.5px] text-faint">Not trusted</span>
                )}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
        <div
          className={cn(
            'flex flex-col p-0',
            projects.length > 0 && 'mt-1 border-t border-border pt-1',
          )}
        >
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
