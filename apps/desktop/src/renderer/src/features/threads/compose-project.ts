import type { Project, ProjectId } from '@ferro/protocol'

/** "No project" as the composer's choice, before its first thread has added it. */
export const NO_PROJECT: ProjectId = 'no-project'

/** The project picked for the composer, when it's one the user added. */
export function pickedProject(chosen: ProjectId | null): ProjectId | null {
  return chosen === NO_PROJECT ? null : chosen
}

/** The projects a user added, without "No project". */
export function ownProjects(projects: readonly Project[]): Project[] {
  return projects.filter((project) => !project.scratch)
}

/**
 * The project a new thread starts in: the one picked, else the one last used, else the first
 * added. `undefined` is "No project", which the user can pick, or has when they added none.
 */
export function composeTarget(
  projects: readonly Project[],
  chosen: ProjectId | null,
  lastUsed: ProjectId | undefined,
): Project | undefined {
  if (chosen === NO_PROJECT) return undefined
  for (const id of [chosen, lastUsed]) {
    const project = projects.find((each) => each.id === id)
    if (project) return project.scratch ? undefined : project
  }
  return ownProjects(projects).at(0)
}
