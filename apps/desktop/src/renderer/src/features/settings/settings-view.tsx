import { AgentsPage } from './agents-page'
import { BudgetsPage } from './budgets-page'
import { KeyboardPage } from './keyboard-page'
import { NotificationsPage } from './notifications-page'
import { ProjectsPage } from './projects-page'
import type { SettingsPage } from './store'

/** The page beside the settings nav, in place of the cards. */
export function SettingsView({ page }: { page: SettingsPage }) {
  return (
    <main className="min-w-0 flex-1 overflow-hidden rounded-lg bg-card">
      {page === 'projects' && <ProjectsPage />}
      {page === 'runtimes' && <AgentsPage />}
      {page === 'budgets' && <BudgetsPage />}
      {page === 'notifications' && <NotificationsPage />}
      {page === 'keyboard' && <KeyboardPage />}
    </main>
  )
}
