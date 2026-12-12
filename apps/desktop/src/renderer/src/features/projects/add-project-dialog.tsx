import { FolderAddIcon } from '@hugeicons/core-free-icons'
import { useEffect, useId, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { toast } from '@/components/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { InstallGitButton, useGitInstalled } from '@/features/setup/steps'

import { ADD_WAYS } from './add-ways'
import {
  type AddWay,
  cancelClone,
  chooseAndAdd,
  cloneParent,
  cloneProject,
  closeAddProject,
  createProject,
  openAddProject,
  useProjects,
} from './store'

const FIRST_FIELD = '[data-slot=dialog-content] input'
const LABEL = 'text-[12px] leading-normal font-normal text-muted-foreground'

/** Adding a project three ways: a folder on this Mac, a repository to clone, or a new one. */
export function AddProjectDialog() {
  const adding = useProjects((state) => state.adding)
  return (
    <>
      <Dialog open={adding !== null} onOpenChange={(open) => !open && closeAddProject()}>
        <DialogContent
          // Clone and New start with typing; the folder tab has no field, so it keeps the default.
          initialFocus={() => document.querySelector<HTMLElement>(FIRST_FIELD) ?? true}
          showCloseButton={false}
          className="top-[18%] left-1/2 block w-[min(480px,calc(100vw-32px))] -translate-x-1/2 translate-y-0 p-5"
        >
          <DialogHeader className="mb-3.5">
            <DialogTitle>Add a project</DialogTitle>
          </DialogHeader>
          {adding && (
            <>
              <WayPicker way={adding} />
              {adding === 'folder' && <OpenFolder />}
              {adding === 'clone' && <CloneForm />}
              {adding === 'new' && <NewForm />}
            </>
          )}
        </DialogContent>
      </Dialog>
      <CloneToasts open={adding !== null} />
    </>
  )
}

/** The three ways, as cards like the first run's, the chosen one lit. */
function WayPicker({ way }: { way: AddWay }) {
  return (
    <ToggleGroup
      aria-label="How"
      value={[way]}
      onValueChange={(next) => {
        const chosen = ADD_WAYS.find((each) => each.way === next[0])
        if (chosen) openAddProject(chosen.way)
      }}
      spacing={1.5}
      className="mb-4 grid w-full grid-cols-3 bg-transparent p-0"
    >
      {ADD_WAYS.map((each) => (
        <ToggleGroupItem
          key={each.way}
          value={each.way}
          className="h-auto flex-col gap-1 rounded-xl px-2.5 py-3 text-[13px] font-normal text-subtle-foreground ring-1 ring-border data-pressed:ring-transparent"
        >
          <Icon icon={each.icon} size="md" />
          <span className="font-medium">{each.label}</span>
          <span className="text-[11.5px] text-faint">{each.detail}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function OpenFolder() {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] text-muted-foreground">
        A git repository, or any folder. You can also drop a folder onto the window.
      </p>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          onClick={() => {
            closeAddProject()
            void chooseAndAdd()
          }}
        >
          <Icon icon={FolderAddIcon} />
          Choose a folder…
        </Button>
      </div>
    </div>
  )
}

function CloneForm() {
  const git = useGitInstalled()
  if (!git) {
    return (
      <div className="flex items-center gap-3">
        <p className="flex-1 text-[12.5px] text-muted-foreground">
          Cloning needs git, which comes with Apple's developer tools. Apple asks in a window of its
          own.
        </p>
        <InstallGitButton />
      </div>
    )
  }
  return <CloneFields />
}

function CloneFields() {
  const clones = useProjects((state) => state.clones)
  const running = Object.entries(clones)
  const [source, setSource] = useState('')
  const [parent, setParent] = useState(cloneParent)
  const sourceId = useId()
  const parentId = useId()
  const clone = async () => {
    const cloned = await cloneProject(source.trim(), parent)
    if (cloned) closeAddProject()
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (source.trim() !== '') void clone()
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel className={LABEL} htmlFor={sourceId}>
          Repository
        </FieldLabel>
        <Input
          id={sourceId}
          value={source}
          onChange={(event) => setSource(event.target.value)}
          placeholder="https://github.com/acme/web, or acme/web"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Field className="gap-1.5">
        <FieldLabel className={LABEL} htmlFor={parentId}>
          Clone into
        </FieldLabel>
        <div className="flex gap-2">
          <Input
            id={parentId}
            value={parent}
            onChange={(event) => setParent(event.target.value)}
            spellCheck={false}
          />
          <Button
            variant="secondary"
            onClick={() => {
              void window.ferro.chooseFolder().then((chosen) => chosen && setParent(chosen))
            }}
          >
            Choose…
          </Button>
        </div>
      </Field>
      {running.map(([id, each]) => (
        <div key={id} className="flex items-center gap-3 text-[12.5px]">
          <div className="min-w-0 flex-1">
            <div className="truncate text-subtle-foreground">
              {each.progress
                ? `${each.progress.stage}… ${each.progress.percent ?? 0}%`
                : `Cloning ${each.source}…`}
            </div>
            <Progress
              value={each.progress?.percent ?? 0}
              className="mt-1 gap-0 [&_[data-slot=progress-indicator]]:bg-progress [&_[data-slot=progress-indicator]]:duration-200 [&_[data-slot=progress-track]]:bg-hover"
            />
          </div>
          <Button size="pick" variant="ghost" onClick={() => cancelClone(id)}>
            Cancel
          </Button>
        </div>
      ))}
      {running.length === 0 && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] text-muted-foreground">
            A taken folder name gets a number, as in web-2.
          </p>
          {source.trim() !== '' && (
            <Button variant="secondary" type="submit">
              Clone
            </Button>
          )}
        </div>
      )}
    </form>
  )
}

function NewForm() {
  const [name, setName] = useState('')
  const [parent, setParent] = useState(cloneParent)
  const nameId = useId()
  const parentId = useId()
  const create = async () => {
    const made = await createProject(name.trim(), parent)
    if (made) closeAddProject()
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() !== '') void create()
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel className={LABEL} htmlFor={nameId}>
          Name
        </FieldLabel>
        <Input
          id={nameId}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="my-app"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Field className="gap-1.5">
        <FieldLabel className={LABEL} htmlFor={parentId}>
          In
        </FieldLabel>
        <div className="flex gap-2">
          <Input
            id={parentId}
            value={parent}
            onChange={(event) => setParent(event.target.value)}
            spellCheck={false}
          />
          <Button
            variant="secondary"
            onClick={() => {
              void window.ferro.chooseFolder().then((chosen) => chosen && setParent(chosen))
            }}
          >
            Choose…
          </Button>
        </div>
      </Field>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] text-muted-foreground">
          Ferro makes the folder and a git repository with a first commit.
        </p>
        {name.trim() !== '' && (
          <Button variant="secondary" type="submit">
            Make project
          </Button>
        )}
      </div>
    </form>
  )
}

/** With the dialog closed, a clone's progress goes on in a toast until it ends. */
function CloneToasts({ open }: { open: boolean }) {
  const clones = useProjects((state) => state.clones)
  useEffect(() => {
    const ids = Object.keys(clones)
    for (const [id, each] of Object.entries(clones)) {
      const title = each.progress
        ? `${each.progress.stage}… ${each.progress.percent ?? 0}%`
        : `Cloning ${each.source}…`
      if (open) toast.close(id)
      else
        toast.add({
          id,
          type: 'loading',
          title,
          description: each.source,
          timeout: 0,
          actionProps: { children: 'Cancel', onClick: () => cancelClone(id) },
        })
    }
    return () => {
      for (const id of ids) if (!(id in useProjects.getState().clones)) toast.close(id)
    }
  }, [clones, open])
  return null
}
