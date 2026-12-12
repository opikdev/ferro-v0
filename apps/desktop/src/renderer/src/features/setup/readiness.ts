import type { ProviderReadiness, ProjectId, Readiness, Provider } from '@ferro/protocol'
import { useEffect } from 'react'
import { create } from 'zustand'

import { useProviders } from '@/features/providers/store'

import { misfit } from './fit'

/** While something is in the way, how often to look again for a fix made in a terminal. */
export const RECHECK_MS = 4000
/** Coming back to the window looks again, at most this often. */
const FOCUS_RECHECK_MS = 15_000
const GITHUB_LATER_KEY = 'ferro.githubLater'

interface SetupState {
  /** `null` until the first check answers. */
  readiness: Readiness | null
  checking: boolean
  checkedAt: number
  /** The user said "Not now" to GitHub, which never blocks. */
  githubLater: boolean
}

export const useSetup = create<SetupState>(() => ({
  readiness: null,
  checking: false,
  checkedAt: 0,
  githubLater: localStorage.getItem(GITHUB_LATER_KEY) === '1',
}))

/** A provider threads can run on now. */
export function isReady(provider: ProviderReadiness): boolean {
  if (provider.version === null || provider.signedIn === 'no') return false
  if (misfit(provider) !== null) return false
  const listed = useProviders
    .getState()
    .providers?.find((each) => each.provider === provider.provider)
  return listed?.problem == null || provider.signedIn === 'yes'
}

let current: Promise<void> | null = null
let queued: Promise<void> | null = null

/**
 * Checks again; a call while a check is out waits for a fresh one, so what it sees is never
 * older than the call.
 */
export function checkSetup(project: ProjectId | null): Promise<void> {
  if (current === null) {
    current = check(project).finally(() => {
      current = null
    })
    return current
  }
  queued ??= current.then(() => {
    queued = null
    return checkSetup(project)
  })
  return queued
}

/** A provider that just became ready is listed again, so its models show up. */
async function check(project: ProjectId | null): Promise<void> {
  useSetup.setState({ checking: true })
  try {
    const before = useSetup.getState().readiness
    const readiness = await window.ferro.request('setup.check', { project })
    useSetup.setState({ readiness, checkedAt: Date.now() })
    const newlyReady = readiness.providers.some(
      (provider) => isReady(provider) && !wasReady(before, provider.provider),
    )
    const unlisted = readiness.providers.some(
      (provider) =>
        provider.signedIn === 'yes' &&
        useProviders.getState().providers?.find((each) => each.provider === provider.provider)
          ?.problem != null,
    )
    if (before !== null && (newlyReady || unlisted)) {
      const providers = await window.ferro.request('provider.refresh', null)
      useProviders.setState({ providers })
    }
  } catch (error) {
    console.error('could not check the setup:', error)
  } finally {
    useSetup.setState({ checking: false })
  }
}

function wasReady(readiness: Readiness | null, id: Provider): boolean {
  const provider = readiness?.providers.find((each) => each.provider === id)
  return provider !== undefined && isReady(provider)
}

export function setGitHubLater(): void {
  localStorage.setItem(GITHUB_LATER_KEY, '1')
  useSetup.setState({ githubLater: true })
}

/** What stops the first thread, if anything, as Send says it. */
export function blockerOf(readiness: Readiness | null, hasProject: boolean): string | null {
  if (readiness && !readiness.git.installed) return 'Install git first'
  if (readiness && !readiness.providers.some(isReady)) return 'Set up a provider first'
  if (!hasProject) return 'Add a project first'
  return null
}

/**
 * Checks when shown and when the project changes, then again every few seconds while
 * `waiting`, and when the window comes back into focus.
 */
export function useReadinessChecks(project: ProjectId | null, waiting: boolean): void {
  useEffect(() => {
    void checkSetup(project)
  }, [project])
  useEffect(() => {
    if (!waiting) return
    const timer = window.setInterval(() => void checkSetup(project), RECHECK_MS)
    return () => window.clearInterval(timer)
  }, [project, waiting])
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - useSetup.getState().checkedAt >= FOCUS_RECHECK_MS) void checkSetup(project)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [project])
}
