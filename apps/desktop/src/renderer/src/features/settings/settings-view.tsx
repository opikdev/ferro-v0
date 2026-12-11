import { AgentsPage } from './agents-page'
import { BudgetsPage } from './budgets-page'
import { DictationPage } from './dictation-page'
import { KeyboardPage } from './keyboard-page'
import { NotificationsPage } from './notifications-page'
import { ProjectsPage } from './projects-page'
import type { SettingsPage } from './store'

/** The page beside the settings nav, in place of the cards. */
export function SettingsView({ page }: { page: SettingsPage }) {
  return (
    <main className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-card">
      <div aria-hidden className="absolute inset-x-0 top-0 h-6 drag-region" />
      {page === 'projects' && <ProjectsPage />}
      {page === 'runtimes' && <AgentsPage />}
      {page === 'budgets' && <BudgetsPage />}
      {page === 'notifications' && <NotificationsPage />}
      {page === 'dictation' && <DictationPage />}
      {page === 'keyboard' && <KeyboardPage />}
    </main>
  )
}
