import { useCallback, useEffect } from 'react'
import { create } from 'zustand'

import { useThreads } from '@/features/threads/store'

import { useSetup } from './readiness'
import { type Step, useSteps } from './steps'

/** Whether the first run fills the window; set once something is missing, cleared on leaving. */
const useShowing = create<{ showing: boolean }>(() => ({ showing: false }))

export interface FirstRun {
  showing: boolean
  step: Step | null
  needsProject: boolean
  /** Called once nothing is in the way, after "All set" has shown. */
  leave: () => void
}

/**
 * The first run: while git, a signed-in provider or any project is missing, setup fills the
 * window in place of the sidebar and cards. It stays until nothing is missing, so connecting
 * a provider doesn't flash the workspace before a project is added.
 */
export function useFirstRun(): FirstRun {
  const readiness = useSetup((state) => state.readiness)
  const loaded = useThreads((state) => state.loaded)
  const noProjects = useThreads((state) => state.projects.length === 0)
  const [step = null] = useSteps() ?? []
  const needsProject = loaded && noProjects
  const missing = readiness !== null && (step !== null || needsProject)
  const showing = useShowing((state) => state.showing)
  useEffect(() => {
    if (missing) useShowing.setState({ showing: true })
  }, [missing])
  const leave = useCallback(() => useShowing.setState({ showing: false }), [])
  return { showing: showing || missing, step, needsProject, leave }
}
