import { create } from 'zustand'

import type { UpdateStatus } from '../../../../shared/api'

export const useUpdates = create<{ status: UpdateStatus }>()(() => ({ status: { state: 'off' } }))

/** Whether the update needs the user: a restart to finish it, or a retry after it failed. */
export function needsAction(status: UpdateStatus): boolean {
  return status.state === 'ready' || status.state === 'failed'
}

/** Follows the updater in main; returns a function that stops. */
export function syncUpdates(): () => void {
  window.ferro.updates
    .status()
    .then((status) => useUpdates.setState({ status }))
    .catch((error: unknown) => console.error('could not read the update status:', error))
  return window.ferro.updates.onStatus((status) => useUpdates.setState({ status }))
}

export function checkForUpdates(): void {
  void window.ferro.updates.check()
}

export function restartToUpdate(): void {
  void window.ferro.updates.install()
}
