import { create } from 'zustand'

import type { DaemonStatus } from '../../../../shared/api'

export const useDaemonStatus = create<DaemonStatus>()(() => ({ state: 'starting' }))

/** Mirrors the main process's view of ferrod; returns a function that stops listening. */
export function watchDaemonStatus(): () => void {
  let heard = false
  const stop = window.ferro.daemon.onStatus((status) => {
    heard = true
    useDaemonStatus.setState(status, true)
  })
  const loadCurrent = async () => {
    const status = await window.ferro.daemon.status()
    if (!heard) useDaemonStatus.setState(status, true)
  }
  loadCurrent().catch((error: unknown) => {
    useDaemonStatus.setState({ state: 'unavailable', reason: String(error) }, true)
  })
  return stop
}
