import type { ProjectId, SetupStep, TerminalId } from '@ferro/protocol'
import { create } from 'zustand'

import { isEnded, remember, useTerminals } from '@/features/terminals/store'

import { checkSetup } from './readiness'

/** The terminal a step starts in; details show it at this size, and it fits once drawn. */
const STEP_SIZE = { cols: 90, rows: 14 }

/** A step that was started: running until its terminal ends, then gone, or failed. */
export interface StepRun {
  /** `null` until the daemon has started it. */
  terminal: TerminalId | null
  failed: boolean
}

export const useSetupRuns = create<Partial<Record<SetupStep, StepRun>>>(() => ({}))

function setRun(step: SetupStep, run: StepRun | undefined): void {
  useSetupRuns.setState({ [step]: run })
}

/**
 * Runs `step` in a terminal of its own. When it ends well, Ferro checks again, the step is
 * forgotten and `then` runs; when it fails, its terminal stays for the details.
 */
export async function runStep(
  step: SetupStep,
  project: ProjectId | null,
  then?: () => void,
): Promise<void> {
  setRun(step, { terminal: null, failed: false })
  try {
    const terminal = await window.ferro.request('setup.run', { step, size: STEP_SIZE })
    remember(terminal)
    setRun(step, { terminal: terminal.id, failed: false })
    const stop = useTerminals.subscribe((state) => {
      const now = state.terminals[terminal.id]
      if (!now || !isEnded(now)) return
      stop()
      // Cancelled: the run is already gone.
      if (useSetupRuns.getState()[step]?.terminal !== terminal.id) return
      if (now.state !== 'exited' || now.exitCode !== 0) {
        setRun(step, { terminal: terminal.id, failed: true })
        return
      }
      // Kept until the check answers, so the row doesn't flash back to its button.
      void checkSetup(project).finally(() => {
        setRun(step, undefined)
        then?.()
      })
    })
  } catch (error) {
    setRun(step, { terminal: null, failed: true })
    console.error(`could not run ${step}:`, error)
  }
}

/** Stops a running step, as when the user gives up on signing in. */
export function cancelStep(step: SetupStep): void {
  const terminal = useSetupRuns.getState()[step]?.terminal
  setRun(step, undefined)
  if (!terminal) return
  window.ferro
    .request('terminal.stop', { terminal })
    .catch((error: unknown) => console.error(`could not stop ${step}:`, error))
}
