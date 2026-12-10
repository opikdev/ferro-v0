import type { Project, Thread } from '@ferro/protocol'
import {
  AiChat02Icon,
  FolderAddIcon,
  LayoutLeftIcon,
  Notification01Icon,
  PencilEdit02Icon,
  Refresh01Icon,
  Settings01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import { runCommand } from '@/features/commands/registry'
import { openSettings } from '@/features/settings/store'
import { toggleSidebar } from '@/features/sidebar/store'
import { addProject, newThread, openThread, projectOf } from '@/features/threads/store'

import { COMMANDS, type CommandId, formatChord } from '../../../../shared/commands'
import { ranked } from './rank'
import { openNextWaiting } from './store'

export type Group = 'Threads' | 'Actions'

export interface Item {
  id: string
  group: Group
  label: string
  icon: IconSvgElement
  /** Shown on the right: a shortcut or the thread's project. */
  aside?: string | undefined
  run: () => void
}

/** What an empty search shows of the threads. */
const RECENT_THREADS = 8
/** Starts a search for actions alone. */
export const ACTIONS_PREFIX = '>'

/** What the palette searches besides its query. */
export interface Context {
  threads: readonly Thread[]
  projects: readonly Project[]
  /** Whether this build can update itself. */
  updatable: boolean
}

/** The command's first keys, as the palette shows them on the right. */
function keysOf(command: CommandId): string | undefined {
  const [keys] = COMMANDS[command].keys
  return keys && formatChord(keys)
}

function actions({ threads, updatable }: Context): Item[] {
  const waiting = threads.some((thread) => thread.state === 'needsYou')
  const all: (Item | false)[] = [
    {
      id: 'new',
      group: 'Actions',
      label: COMMANDS.newThread.label,
      icon: PencilEdit02Icon,
      aside: keysOf('newThread'),
      run: newThread,
    },
    waiting && {
      id: 'waiting',
      group: 'Actions',
      label: COMMANDS.nextNeedsYou.label,
      icon: Notification01Icon,
      aside: keysOf('nextNeedsYou'),
      run: openNextWaiting,
    },
    {
      id: 'project',
      group: 'Actions',
      label: 'Add a project',
      icon: FolderAddIcon,
      run: () => void addProject(),
    },
    {
      id: 'sidebar',
      group: 'Actions',
      label: 'Show or hide the sidebar',
      icon: LayoutLeftIcon,
      aside: keysOf('toggleSidebar'),
      run: toggleSidebar,
    },
    {
      id: 'settings',
      group: 'Actions',
      label: 'Settings',
      icon: Settings01Icon,
      aside: keysOf('settings'),
      run: () => openSettings(),
    },
    {
      id: 'budgets',
      group: 'Actions',
      label: 'Settings: budgets',
      icon: Wallet01Icon,
      run: () => openSettings('budgets'),
    },
    {
      id: 'notifications',
      group: 'Actions',
      label: 'Settings: notifications',
      icon: Notification01Icon,
      run: () => openSettings('notifications'),
    },
    updatable && {
      id: 'update',
      group: 'Actions',
      label: 'Check for updates',
      icon: Refresh01Icon,
      run: () => runCommand('checkForUpdates'),
    },
  ]
  return all.filter((item) => item !== false)
}

function threadItems(threads: readonly Thread[], projects: readonly Project[]): Item[] {
  return threads
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map((thread) => ({
      id: `thread:${thread.id}`,
      group: 'Threads' as const,
      label: thread.title,
      icon: AiChat02Icon,
      aside: projectOf(projects, thread.project)?.name ?? '',
      run: () => openThread(thread.id),
    }))
}

/** What the palette lists for `query`: recent threads first, or matches, then actions. */
export function search(query: string, context: Context): Item[] {
  const label = (item: Item) => item.label
  if (query.startsWith(ACTIONS_PREFIX)) {
    return ranked(query.slice(ACTIONS_PREFIX.length), actions(context), label)
  }
  const found = ranked(query, threadItems(context.threads, context.projects), label)
  return [
    ...(query.trim() === '' ? found.slice(0, RECENT_THREADS) : found),
    ...ranked(query, actions(context), label),
  ]
}
