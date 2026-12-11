import type { Project, Thread } from '@ferro/protocol'
import {
  AiChat02Icon,
  Cancel01Icon,
  DashboardSquare01Icon,
  ExpandIcon,
  FolderAddIcon,
  LayoutLeftIcon,
  LayoutTwoColumnIcon,
  LayoutTwoRowIcon,
  Notification01Icon,
  PencilEdit02Icon,
  PlusSignIcon,
  Refresh01Icon,
  Settings01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import { runCommand } from '@/features/commands/registry'
import { KIND_INFO, kindApplies } from '@/features/layout/kinds'
import { PRESET_IDS, PRESETS } from '@/features/layout/presets'
import { useLayout } from '@/features/layout/store'
import { openAddProject } from '@/features/projects/store'
import { SETTINGS_INDEX } from '@/features/settings/settings-index'
import { PAGES } from '@/features/settings/sidebar-parts'
import { goToSetting, openSettings } from '@/features/settings/store'
import { toggleSidebar } from '@/features/sidebar/store'
import { newThread, openThread, projectOf } from '@/features/threads/store'

import { COMMANDS, type CommandId, formatChord } from '../../../../shared/commands'
import { keysOf as boundKeys } from '../../../../shared/keymap'
import { ranked } from './rank'
import { openNextWaiting } from './store'

export type Group = 'Threads' | 'Actions' | 'Settings'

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
  /** The card and tab commands that can run now. */
  cardCommands?: readonly CommandId[]
  /** The thread companions follow; only layouts whose cards can show it are offered. */
  anchor?: Thread | undefined
}

/** The card and tab commands the palette can offer. */
export const CARD_COMMANDS: readonly CommandId[] = [
  'newTab',
  'splitRight',
  'splitDown',
  'maximizeCard',
  'closeCard',
  'reopenTab',
]

/** Card and tab commands the palette offers, each only while it can run. */
const CARD_ACTIONS: readonly { command: CommandId; icon: IconSvgElement }[] = [
  { command: 'newTab', icon: PlusSignIcon },
  { command: 'splitRight', icon: LayoutTwoColumnIcon },
  { command: 'splitDown', icon: LayoutTwoRowIcon },
  { command: 'maximizeCard', icon: ExpandIcon },
  { command: 'closeCard', icon: Cancel01Icon },
  { command: 'reopenTab', icon: Refresh01Icon },
]

/** The command's first keys, as the palette shows them on the right. */
function keysOf(command: CommandId): string | undefined {
  const [keys] = boundKeys(command)
  return keys && formatChord(keys)
}

function cardActions(
  available: readonly CommandId[],
  anchor: Thread | undefined,
  projects: readonly Project[],
): Item[] {
  const commands = CARD_ACTIONS.filter(({ command }) => available.includes(command)).map(
    ({ command, icon }): Item => ({
      id: command,
      group: 'Actions',
      label: COMMANDS[command].label,
      icon,
      aside: keysOf(command),
      run: () => runCommand(command),
    }),
  )
  const fitting = PRESET_IDS.filter(
    (preset) =>
      !anchor || PRESETS[preset].kinds.every((kind) => kindApplies(kind, anchor, projects)),
  )
  const presets = fitting.map((preset): Item => ({
    id: `preset:${preset}`,
    group: 'Actions',
    label: PRESETS[preset].label,
    icon: DashboardSquare01Icon,
    aside: ['thread' as const, ...PRESETS[preset].kinds]
      .map((kind) => KIND_INFO[kind].label)
      .join(' · '),
    run: () => useLayout.getState().applyPreset(preset),
  }))
  return [...commands, ...presets]
}

function actions({ threads, projects, updatable, cardCommands = [], anchor }: Context): Item[] {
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
      run: () => openAddProject(),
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
    updatable && {
      id: 'update',
      group: 'Actions',
      label: 'Check for updates',
      icon: Refresh01Icon,
      run: () => runCommand('checkForUpdates'),
    },
  ]
  return [...all.filter((item) => item !== false), ...cardActions(cardCommands, anchor, projects)]
}

/** Each Settings page and row; picking a row opens its page and points it out. */
function settingItems(): Item[] {
  return SETTINGS_INDEX.map(({ page, row, label }) => {
    const shown = PAGES.find((each) => each.page === page)
    return {
      id: `setting:${page}:${row ?? ''}`,
      group: 'Settings' as const,
      label,
      icon: shown?.icon ?? Settings01Icon,
      aside: row === undefined ? undefined : shown?.label,
      run: () => (row === undefined ? openSettings(page) : goToSetting(page, row)),
    }
  })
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
  // Settings would crowd an empty palette, so they show only for words typed.
  const settings = (words: string) =>
    words.trim() === '' ? [] : ranked(words, settingItems(), label)
  if (query.startsWith(ACTIONS_PREFIX)) {
    const words = query.slice(ACTIONS_PREFIX.length)
    return [...ranked(words, actions(context), label), ...settings(words)]
  }
  const found = ranked(query, threadItems(context.threads, context.projects), label)
  return [
    ...(query.trim() === '' ? found.slice(0, RECENT_THREADS) : found),
    ...ranked(query, actions(context), label),
    ...settings(query),
  ]
}
