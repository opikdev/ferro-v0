export type DaemonStatus =
  | { state: 'starting' }
  | { state: 'connected'; version: string; pid: number }
  | { state: 'unavailable'; reason: string }

export const IpcChannel = {
  daemonStatus: 'daemon:status',
  daemonStatusChanged: 'daemon:status-changed',
  daemonRetry: 'daemon:retry',
} as const

/** What the preload script exposes to the window as `window.ferro`. */
export interface FerroApi {
  daemon: {
    status(): Promise<DaemonStatus>
    retry(): Promise<void>
    onStatus(listener: (status: DaemonStatus) => void): () => void
  }
}
