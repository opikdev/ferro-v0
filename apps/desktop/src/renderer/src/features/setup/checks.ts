import { pickedProject } from '@/features/threads/compose-project'
import { useThreads } from '@/features/threads/store'

import { useReadinessChecks } from './readiness'
import { useSteps } from './steps'

/** Checks what's set up, and again every few seconds while anything is in the way. */
export function useSetupChecks(): void {
  const project = useThreads((state) => pickedProject(state.composeProject))
  const steps = useSteps()
  useReadinessChecks(project, steps === null || steps.length > 0)
}
