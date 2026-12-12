import type { CloneProgress, Notice, Project, ProjectColor, ProjectId } from '@ferro/protocol'
import { create } from 'zustand'

import { showError, showInfo } from '@/features/notices/show'
import { attempt, chooseComposeProject, useThreads } from '@/features/threads/store'

/** Where clones go until the user picks another folder. */
const DEFAULT_CLONE_PARENT = '~/Projects'
const CLONE_PARENT_KEY = 'ferro.cloneParent'

/** Which way the add dialog opens on. */
export type AddWay = 'folder' | 'clone' | 'new'

interface ProjectsState {
  /** The add dialog's tab, or `null` while it's closed. */
  adding: AddWay | null
  /** Clones in progress, by the name this window gave each. */
  clones: Record<string, { source: string; progress: CloneProgress | null }>
}

export const useProjects = create<ProjectsState>(() => ({ adding: null, clones: {} }))

export function openAddProject(way: AddWay = 'folder'): void {
  useProjects.setState({ adding: way })
}

export function closeAddProject(): void {
  useProjects.setState({ adding: null })
}

/** Puts a project ferrod answered with into the list, in place if it's already there. */
export function keepProject(project: Project): void {
  useThreads.setState((state) => {
    const at = state.projects.findIndex((each) => each.id === project.id)
    return {
      projects: at < 0 ? [...state.projects, project] : state.projects.with(at, project),
    }
  })
}

/** Adds the folder at `path` and starts the next thread in it. */
export async function addFolder(path: string): Promise<Project | undefined> {
  const known = useThreads.getState().projects.some((each) => each.path === path)
  const project = await attempt(() => window.ferro.request('project.add', { path }))
  if (!project) return undefined
  keepProject(project)
  chooseComposeProject(project.id)
  if (known) showInfo(`Already added. Switched to ${project.name}`)
  else if (project.defaultBranch === null) offerGit(project)
  else showInfo(`Added ${project.name}`)
  return project
}

/**
 * Adds several folders, as picked from the first run's suggestions; the first one added becomes
 * the one new threads start in.
 */
export async function addFolders(paths: readonly string[]): Promise<void> {
  let first = true
  for (const path of paths) {
    // One at a time: each new tile is picked to differ from those already added.
    // oxlint-disable-next-line no-await-in-loop
    const project = await attempt(() => window.ferro.request('project.add', { path }))
    if (!project) continue
    keepProject(project)
    if (first) chooseComposeProject(project.id)
    first = false
  }
}

/** A folder outside git works as it is; git gives its threads worktrees of their own. */
function offerGit(project: Project): void {
  showInfo(
    `Added ${project.name} as a plain folder`,
    'Threads work in the folder itself, one at a time. Start git in Settings to give each its own worktree.',
  )
}

/** Asks for a folder and adds it. */
export async function chooseAndAdd(): Promise<Project | undefined> {
  const path = await window.ferro.chooseFolder()
  return path === null ? undefined : addFolder(path)
}

export function cloneParent(): string {
  return localStorage.getItem(CLONE_PARENT_KEY) ?? DEFAULT_CLONE_PARENT
}

/** Clones `source` into `parent`, keeping its progress for the dialog and the toast. */
export async function cloneProject(source: string, parent: string): Promise<Project | undefined> {
  localStorage.setItem(CLONE_PARENT_KEY, parent)
  const clone = crypto.randomUUID()
  useProjects.setState((state) => ({
    clones: { ...state.clones, [clone]: { source, progress: null } },
  }))
  try {
    const project = await window.ferro.request('project.clone', {
      clone,
      source,
      parent,
    })
    keepProject(project)
    chooseComposeProject(project.id)
    showInfo(`Cloned ${project.name}`)
    return project
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!message.includes('cancelled')) showError(message, signInHint(message))
    return undefined
  } finally {
    useProjects.setState((state) => {
      const { [clone]: _done, ...rest } = state.clones
      return { clones: rest }
    })
  }
}

/** A clone refused for want of access may only need the user signed in to GitHub. */
function signInHint(message: string): string | undefined {
  const lower = message.toLowerCase()
  return lower.includes('not found') || lower.includes('publickey') || lower.includes('auth')
    ? 'If it’s private, sign in to GitHub with `gh auth login`, then try again.'
    : undefined
}

export function cancelClone(clone: string): void {
  void attempt(() => window.ferro.request('project.cancelClone', { clone }))
}

export async function createProject(name: string, parent: string): Promise<Project | undefined> {
  const project = await attempt(() => window.ferro.request('project.create', { name, parent }))
  if (!project) return undefined
  keepProject(project)
  chooseComposeProject(project.id)
  showInfo(`Made ${project.name}`)
  return project
}

export async function updateProject(
  project: ProjectId,
  change: { name?: string; color?: ProjectColor; letters?: string },
): Promise<void> {
  const updated = await attempt(() =>
    window.ferro.request('project.update', {
      project,
      name: change.name ?? null,
      color: change.color ?? null,
      letters: change.letters ?? null,
    }),
  )
  if (updated) keepProject(updated)
}

export async function removeProject(project: ProjectId): Promise<void> {
  const removed = await attempt(() => window.ferro.request('project.remove', { project }))
  if (removed === undefined) return
  useThreads.setState((state) => ({
    projects: state.projects.filter((each) => each.id !== project),
    threads: state.threads.filter((each) => each.project !== project),
    composeProject: state.composeProject === project ? null : state.composeProject,
  }))
}

/** Asks where a missing project's folder went, and points the project there. */
export async function locateProject(project: ProjectId): Promise<void> {
  const path = await window.ferro.chooseFolder()
  if (path === null) return
  const found = await attempt(() => window.ferro.request('project.locate', { project, path }))
  if (found) keepProject(found)
}

export async function startGit(project: ProjectId): Promise<void> {
  const started = await attempt(() => window.ferro.request('project.init', { project }))
  if (started) keepProject(started)
}

/** Keeps clone progress in step with ferrod; returns a function that stops. */
export function syncProjects(): () => void {
  return window.ferro.onNotice(receive)
}

function receive(notice: Notice): void {
  if (notice.method !== 'project.cloneProgress') return
  const progress = notice.params
  useProjects.setState((state) => {
    const clone = state.clones[progress.clone]
    return clone ? { clones: { ...state.clones, [progress.clone]: { ...clone, progress } } } : state
  })
}
