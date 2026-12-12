import type { Notice, ProjectId, Settings } from '@ferro/protocol'
import { create } from 'zustand'

import { useDaemonStatus } from '@/features/daemon/status'
import { focusedColumn } from '@/features/layout/columns'
import { useLayout } from '@/features/layout/store'
import { attempt, useThreads } from '@/features/threads/store'

export type SettingsPage =
  | 'projects'
  | 'providers'
  | 'agents'
  | 'github'
  | 'budgets'
  | 'notifications'
  | 'browser'
  | 'dictation'
  | 'keyboard'

interface SettingsState {
  /** `null` until ferrod answers. */
  settings: Settings | null
  /** Spent today, in millionths of a dollar. */
  spentToday: number
  /** The page shown while Settings is open; `null` when it is closed. */
  page: SettingsPage | null
  /** The project the Projects page shows; the first when unset. */
  project: ProjectId | null
  /** The row the palette went to, flashed once; `at` tells one visit from the next. */
  flash: { row: string; at: number } | null
}

export const useSettings = create<SettingsState>()(() => ({
  settings: null,
  spentToday: 0,
  page: null,
  project: null,
  flash: null,
}))

export function openSettings(page: SettingsPage = 'projects'): void {
  useSettings.setState({ page })
}

export function showProject(project: ProjectId): void {
  useSettings.setState({ page: 'projects', project })
}

/** Opens the page a setting is on and flashes its row. */
export function goToSetting(page: SettingsPage, row: string): void {
  useSettings.setState({ page, flash: { row, at: Date.now() } })
}

export function closeSettings(): void {
  useSettings.setState({ page: null, flash: null })
}

/** Saves a change; a refusal rejects, for the field that made it to show. */
export async function saveSettings(change: Partial<Settings>): Promise<void> {
  const { settings } = useSettings.getState()
  if (!settings) return
  const saved = await window.ferro.request('settings.set', { ...settings, ...change })
  useSettings.setState({ settings: saved })
}

/** Saves a change from a control that has no place to show a refusal. */
export function saveSettingsNow(change: Partial<Settings>): void {
  void attempt(() => saveSettings(change))
}

/** Keeps the settings and today's spend in step with ferrod; returns a function that stops. */
export function syncSettings(): () => void {
  const stopNotices = window.ferro.onNotice(receive)
  const stopStatus = useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') void attempt(refresh)
  })
  if (useDaemonStatus.getState().state === 'connected') void attempt(refresh)
  // Opening a thread, even the current one, marks it seen, so that is the signal to leave.
  const stopThreads = useThreads.subscribe((state, previous) => {
    if (state.seen !== previous.seen) closeSettings()
  })
  // So does starting a new one.
  const stopDraft = useLayout.subscribe((layout, previous) => {
    const composing = focusedColumn(layout).thread === null
    if (composing && focusedColumn(previous) !== focusedColumn(layout)) closeSettings()
  })
  return () => {
    stopNotices()
    stopStatus()
    stopThreads()
    stopDraft()
  }
}

async function refresh(): Promise<void> {
  const [settings, spend] = await Promise.all([
    window.ferro.request('settings.get', null),
    window.ferro.request('spend.today', null),
  ])
  useSettings.setState({ settings, spentToday: spend.today })
}

function receive(notice: Notice): void {
  if (notice.method === 'settings.updated') useSettings.setState({ settings: notice.params })
  else if (notice.method === 'spend.updated')
    useSettings.setState({ spentToday: notice.params.today })
}
