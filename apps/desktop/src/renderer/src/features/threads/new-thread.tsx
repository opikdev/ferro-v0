import type { Project } from '@ferro/protocol'
import { ArrowDown01Icon, FolderAddIcon, GitBranchIcon } from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'

import { Icon } from '@/components/icon'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu'

import { Composer } from './composer'
import { ProjectTile } from './project-tile'
import { addProject, closeNewThread, createThread, useThreads } from './store'

/** Starts a thread: what to do, and in which project. */
export function NewThread() {
  const projects = useThreads((state) => state.projects)
  const lastUsed = useThreads(
    (state) => state.threads.toSorted((a, b) => b.createdAt - a.createdAt).at(0)?.project,
  )
  const [chosen, setChosen] = useState<Project['id'] | null>(null)
  const project =
    projects.find((each) => each.id === chosen) ??
    projects.find((each) => each.id === lastUsed) ??
    projects.at(0)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeNewThread()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const add = async () => {
    const added = await addProject()
    if (added) setChosen(added.id)
    return added
  }

  const start = async (prompt: string) => {
    const target = project ?? (await add())
    return target
      ? createThread(target.id, prompt, { runtime: 'claude', model: null, effort: null })
      : false
  }

  return (
    <section
      aria-label="New thread"
      className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4.5 overflow-auto rounded-lg bg-card p-6"
    >
      <h2 className="text-[20px] font-medium tracking-[-0.02em]">What should we work on?</h2>
      <div className="w-[min(680px,100%)]">
        <Composer placeholder="Describe the work…" onSend={start} focusOnShow>
          <div className="flex flex-wrap items-center gap-0.5 px-1 pt-1.5 text-[12.5px] text-muted-foreground">
            <Menu>
              <MenuTrigger className="inline-flex h-6.5 items-center gap-1.5 rounded-md px-1.5 whitespace-nowrap outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring data-popup-open:bg-hover data-popup-open:text-foreground">
                {project ? (
                  <>
                    <ProjectTile project={project} small />
                    {project.name}
                  </>
                ) : (
                  'Choose a project'
                )}
                <Icon icon={ArrowDown01Icon} />
              </MenuTrigger>
              <MenuContent>
                {projects.map((each) => (
                  <MenuItem key={each.id} onClick={() => setChosen(each.id)}>
                    <ProjectTile project={each} small />
                    <span className="flex-1 truncate">{each.name}</span>
                  </MenuItem>
                ))}
                {projects.length > 0 && <MenuSeparator />}
                <MenuItem onClick={() => void add()}>
                  <Icon icon={FolderAddIcon} size="md" />
                  Add a project…
                </MenuItem>
              </MenuContent>
            </Menu>
            {project && (
              <span className="inline-flex h-6.5 items-center gap-1.5 px-1.5 whitespace-nowrap">
                <Icon icon={GitBranchIcon} />
                New worktree from {project.defaultBranch}
              </span>
            )}
          </div>
        </Composer>
      </div>
    </section>
  )
}
