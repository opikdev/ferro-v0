import { useEffect } from 'react'

import { AgentsPage } from './agents-page'
import { BrowserPage } from './browser-page'
import { BudgetsPage } from './budgets-page'
import { DictationPage } from './dictation-page'
import { GitHubPage } from './github-page'
import { KeyboardPage } from './keyboard-page'
import { NotificationsPage } from './notifications-page'
import { ProjectsPage } from './projects-page'
import { ProvidersPage } from './providers-page'
import { closeSettings, type SettingsPage } from './store'

/** Something open over the page that takes Escape for itself. */
const OVERLAY = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]'

/** The page beside the settings nav, in place of the cards. Escape leaves. */
export function SettingsView({ page }: { page: SettingsPage }) {
  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector(OVERLAY)) return
      closeSettings()
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [])
  return (
    <main className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-card">
      <div aria-hidden className="absolute inset-x-0 top-0 h-6 drag-region" />
      {page === 'projects' && <ProjectsPage />}
      {page === 'providers' && <ProvidersPage />}
      {page === 'agents' && <AgentsPage />}
      {page === 'github' && <GitHubPage />}
      {page === 'budgets' && <BudgetsPage />}
      {page === 'notifications' && <NotificationsPage />}
      {page === 'browser' && <BrowserPage />}
      {page === 'dictation' && <DictationPage />}
      {page === 'keyboard' && <KeyboardPage />}
    </main>
  )
}
