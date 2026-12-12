import { useCallback, useEffect } from 'react'
import { create } from 'zustand'

import { ownProjects } from '@/features/threads/compose-project'
import { useThreads } from '@/features/threads/store'

import { useSetup } from './readiness'
import { type Step, useSteps } from './steps'

/** Set once the user went in without a project, which no later launch asks for again. */
const STARTED_KEY = 'ferro.started'

/** Whether the first run fills the window; set once something is missing, cleared on leaving. */
const useShowing = create<{ showing: boolean; started: boolean }>(() => ({
  showing: false,
  started: localStorage.getItem(STARTED_KEY) === '1',
}))

export interface FirstRun {
  showing: boolean
  step: Step | null
  needsProject: boolean
  /** Called once nothing is in the way, after "All set" has shown. */
  leave: () => void
}

/** Goes in without a project; threads then start in a folder of their own. */
export function startWithoutProject(): void {
  localStorage.setItem(STARTED_KEY, '1')
  useShowing.setState({ started: true, showing: false })
}

/**
 * The first run: while no AI account is connected, or there's no project and the user hasn't
 * gone in without one, setup fills the window in place of the sidebar and cards. It stays until
 * then, so connecting an account doesn't flash the workspace before the user picks what's next.
 */
export function useFirstRun(): FirstRun {
  const readiness = useSetup((state) => state.readiness)
  const loaded = useThreads((state) => state.loaded)
  const noProjects = useThreads((state) => ownProjects(state.projects).length === 0)
  const [step = null] = useSteps() ?? []
  const { showing, started } = useShowing()
  const needsProject = loaded && noProjects && !started
  const missing = readiness !== null && (step !== null || needsProject)
  useEffect(() => {
    if (missing) useShowing.setState({ showing: true })
  }, [missing])
  const leave = useCallback(() => useShowing.setState({ showing: false }), [])
  return { showing: showing || missing, step, needsProject, leave }
}
