import { FolderAddIcon } from '@hugeicons/core-free-icons'
import { useEffect, useId, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { InstallGitButton, useGitInstalled } from '@/features/setup/steps'
import { cn } from '@/lib/utils'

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
          <DialogTitle className="mb-3.5">Add a project</DialogTitle>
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
    <fieldset aria-label="How" className="mb-4 grid grid-cols-3 gap-1.5">
      {ADD_WAYS.map((each) => (
        <button
          key={each.way}
          type="button"
          aria-pressed={each.way === way}
          onClick={() => openAddProject(each.way)}
          className={cn(
            'flex flex-col items-center gap-1 rounded-xl px-2.5 py-3 ring-1 transition-colors duration-(--duration-fast)',
            each.way === way
              ? 'bg-selected text-foreground ring-transparent'
              : 'text-subtle-foreground ring-border hover:bg-hover hover:text-foreground',
          )}
        >
          <Icon icon={each.icon} size="md" />
          <span className="font-medium">{each.label}</span>
          <span className="text-[11.5px] text-faint">{each.detail}</span>
        </button>
      ))}
    </fieldset>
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
      <Field id={sourceId} label="Repository">
        <Input
          id={sourceId}
          value={source}
          onChange={(event) => setSource(event.target.value)}
          placeholder="https://github.com/acme/web, or acme/web"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Field id={parentId} label="Clone into">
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
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-hover">
              <div
                className="h-full bg-progress transition-[width] duration-200 ease-out"
                style={{ width: `${each.progress?.percent ?? 0}%` }}
              />
            </div>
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
      <Field id={nameId} label="Name">
        <Input
          id={nameId}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="my-app"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Field id={parentId} label="In">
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

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12px] text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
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
