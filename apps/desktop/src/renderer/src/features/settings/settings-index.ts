import type { SettingsPage } from './store'

/** Every page and row of Settings the palette can find, by the words people search for. */
export const SETTINGS_INDEX: readonly { page: SettingsPage; row?: string; label: string }[] = [
  { page: 'projects', label: 'Projects' },
  { page: 'projects', row: 'setup', label: 'Worktree setup command' },
  { page: 'projects', row: 'copy', label: 'Copy files into worktrees' },
  { page: 'projects', row: 'dev', label: 'Dev server command' },
  { page: 'projects', row: 'checks', label: 'Checks' },
  { page: 'projects', row: 'fix-rounds', label: 'Fix rounds' },
  { page: 'projects', row: 'trust', label: 'Trust project setup' },
  { page: 'projects', row: 'remove-project', label: 'Remove project' },
  { page: 'agents', label: 'Agents' },
  { page: 'agents', row: 'github', label: 'GitHub' },
  { page: 'agents', row: 'access', label: 'Agent access' },
  { page: 'agents', row: 'tasks-at-once', label: 'Tasks at once' },
  { page: 'namedAgents', label: 'Named agents' },
  { page: 'budgets', label: 'Budgets' },
  { page: 'budgets', row: 'daily-budget', label: 'Daily budget' },
  { page: 'budgets', row: 'thread-budget', label: 'Per-thread budget' },
  { page: 'budgets', row: 'warn-at', label: 'Warn at' },
  { page: 'budgets', row: 'spend-history', label: 'Spend history' },
  { page: 'notifications', label: 'Notifications' },
  { page: 'dictation', label: 'Dictation' },
  { page: 'dictation', row: 'speech-model', label: 'Speech model' },
  { page: 'keyboard', label: 'Keyboard shortcuts' },
]
