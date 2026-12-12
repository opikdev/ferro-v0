import type { Project, ProjectColor } from '@ferro/protocol'
import { type ReactNode, useRef, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { removeProject, updateProject } from '@/features/projects/store'
import { ProjectTile, TILE_COLOR_NAMES, TILE_COLORS } from '@/features/threads/project-tile'
import { useThreads } from '@/features/threads/store'

const COLORS: readonly ProjectColor[] = [
  'sky',
  'amber',
  'violet',
  'lime',
  'rose',
  'teal',
  'sand',
  'pink',
]
const MAX_LETTERS = 2

/**
 * The project's tile and name: the tile opens its colour and letters, the name renames in place.
 * `children` sits at the end of the line, such as a way to another project.
 */
export function ProjectIdentity({ project, children }: { project: Project; children?: ReactNode }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <TilePicker project={project} />
      <ProjectName key={project.id} project={project} />
      <span className="flex-1" />
      {children}
    </div>
  )
}

function TilePicker({ project }: { project: Project }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="Change the tile"
        className="rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="block scale-150 p-1">
          <ProjectTile project={project} />
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-3">
        <FieldSet className="gap-0">
          <FieldLegend
            variant="label"
            className="mb-2 text-[12px] font-normal text-muted-foreground"
          >
            Colour
          </FieldLegend>
          <ToggleGroup
            aria-label="Colour"
            value={project.color ? [project.color] : []}
            onValueChange={(pressed) => {
              const color = COLORS.find((each) => pressed.includes(each))
              // Pressing the chosen colour again would leave none.
              if (color) void updateProject(project.id, { color })
            }}
            spacing={1.5}
            className="grid grid-cols-8 bg-transparent p-0"
          >
            {COLORS.map((color) => (
              <Tooltip key={color}>
                <TooltipTrigger
                  render={
                    <ToggleGroupItem
                      value={color}
                      aria-label={TILE_COLOR_NAMES[color]}
                      style={{ background: TILE_COLORS[color] }}
                      className="size-5 min-w-0 rounded-full p-0 outline-offset-2 hover:bg-transparent data-pressed:outline-2 data-pressed:outline-foreground"
                    />
                  }
                />
                <TooltipContent>{TILE_COLOR_NAMES[color]}</TooltipContent>
              </Tooltip>
            ))}
          </ToggleGroup>
        </FieldSet>
        <Field className="mt-3 gap-1.5">
          <FieldLabel htmlFor="letters" className="text-[12px] font-normal text-muted-foreground">
            Letters
          </FieldLabel>
          <Input
            id="letters"
            key={project.letters}
            defaultValue={project.letters}
            maxLength={MAX_LETTERS}
            onBlur={(event) => {
              const letters = event.target.value.trim()
              if (letters !== '' && letters !== project.letters)
                void updateProject(project.id, { letters })
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
            className="w-16 bg-card text-[12.5px]"
          />
        </Field>
      </PopoverContent>
    </Popover>
  )
}

/** Double-click or F2 renames; Enter keeps it, Escape puts the old name back. */
function ProjectName({ project }: { project: Project }) {
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    const name = draft?.trim() ?? ''
    if (name !== '' && name !== project.name) void updateProject(project.id, { name })
    setDraft(null)
  }
  if (draft !== null) {
    return (
      <Input
        aria-label="Project name"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by the user to type in
        autoFocus
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save()
          if (event.key === 'Escape') setDraft(null)
        }}
        className="h-8 min-w-0 flex-1 bg-card px-2 text-[16px] font-medium"
      />
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            onDoubleClick={() => setDraft(project.name)}
            onKeyDown={(event) => {
              if (event.key === 'F2') setDraft(project.name)
            }}
            className="h-auto justify-start rounded-md px-2 py-1 text-left text-[16px] font-medium text-foreground"
          />
        }
      >
        <span className="truncate">{project.name}</span>
      </TooltipTrigger>
      <TooltipContent>Double-click or press F2 to rename</TooltipContent>
    </Tooltip>
  )
}

/** Asks before a project goes; its folder and worktrees stay, and adding it again brings it back. */
export function RemoveProjectDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const threads = useThreads((state) => state.threads)
  const cancel = useRef<HTMLButtonElement>(null)
  const own = threads.filter((thread) => thread.project === project.id)
  const running = own.filter((thread) => thread.state === 'running').length
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {project.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {own.length === 0
              ? 'It leaves the sidebar.'
              : `Its ${own.length} ${own.length === 1 ? 'thread is' : 'threads are'} archived${running > 0 ? `, and ${running} running ${running === 1 ? 'agent stops' : 'agents stop'}` : ''}.`}{' '}
            The folder and its worktrees stay on disk. Add the folder again to bring it all back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={() => void removeProject(project.id)}>
            Remove project
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
