import type { Project, Thread } from '@ferro/protocol'
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Archive02Icon,
  Cancel01Icon,
  Copy01Icon,
  DashboardSquare01Icon,
  Delete02Icon,
  ExpandIcon,
  FolderAddIcon,
  FolderOpenIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  KeyboardIcon,
  LayoutLeftIcon,
  LayoutTwoColumnIcon,
  LayoutTwoRowIcon,
  Notification01Icon,
  NotificationOff01Icon,
  PencilEdit02Icon,
  PinIcon,
  PinOffIcon,
  PlusSignIcon,
  Refresh01Icon,
  Rocket01Icon,
  Settings01Icon,
  StopIcon,
  TextIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import { runCommand } from '@/features/commands/registry'
import { KIND_INFO, kindApplies, SHOW_COMMAND, TOOL_KINDS } from '@/features/layout/kinds'
import { PRESET_IDS, PRESETS } from '@/features/layout/presets'
import { useLayout } from '@/features/layout/store'
import { merge, ship } from '@/features/line/store'
import { muteForAnHour, unmute, useNotePrefs } from '@/features/notifications/store'
import { openAddProject } from '@/features/projects/store'
import { openSettings } from '@/features/settings/store'
import { archive, askDelete, stop, togglePin } from '@/features/sidebar/act'
import { toggleSidebar } from '@/features/sidebar/store'
import { oneLine } from '@/features/sidebar/truncated-title'
import { askRename } from '@/features/threads/rename-request'
import { newThread } from '@/features/threads/store'

import { COMMANDS, type CommandId, formatChord } from '../../../../shared/commands'
import { keysOf as boundKeys } from '../../../../shared/keymap'
import { isMuted } from '../../../../shared/notes'
import type { Item } from './items'
import { openNextWaiting } from './store'

/** What the actions depend on: what's open, what can run, and the thread being shown. */
export interface ActionContext {
  threads: readonly Thread[]
  projects: readonly Project[]
  /** Whether this build can update itself. */
  updatable: boolean
  /** The card and tab commands that can run now. */
  cardCommands: readonly CommandId[]
  /** The thread the cards follow, which the thread actions act on. */
  anchor: Thread | undefined
  /** Whether the anchor sits in the sidebar's Done group, where it can be archived. */
  anchorDone: boolean
}

/** The card and tab commands the palette can offer, each only while it can run. */
const CARD_ACTIONS: readonly { command: CommandId; icon: IconSvgElement }[] = [
  { command: 'toggleBeside', icon: LayoutTwoColumnIcon },
  { command: 'newTab', icon: PlusSignIcon },
  { command: 'closeAllTools', icon: Cancel01Icon },
  { command: 'splitRight', icon: LayoutTwoColumnIcon },
  { command: 'splitDown', icon: LayoutTwoRowIcon },
  { command: 'maximizeCard', icon: ExpandIcon },
  { command: 'closeCard', icon: Cancel01Icon },
  { command: 'reopenTab', icon: Refresh01Icon },
  { command: 'focusLeft', icon: ArrowLeft01Icon },
  { command: 'focusRight', icon: ArrowRight01Icon },
  { command: 'focusUp', icon: ArrowUp01Icon },
  { command: 'focusDown', icon: ArrowDown01Icon },
]

export const CARD_COMMANDS: readonly CommandId[] = CARD_ACTIONS.map((each) => each.command)

/** The command's first keys, as the palette shows them on the right. */
export function keysOf(id: CommandId): string | undefined {
  const [keys] = boundKeys(id)
  return keys && formatChord(keys)
}

function plainAction(id: string, label: string, icon: IconSvgElement, run: () => void): Item {
  return { id, group: 'Actions', label, lead: { type: 'icon', icon }, run }
}

function command(
  id: CommandId,
  icon: IconSvgElement,
  run: () => void = () => void runCommand(id),
): Item {
  return { ...plainAction(id, COMMANDS[id].label, icon, run), keys: keysOf(id) }
}

function general({ threads, updatable }: ActionContext): Item[] {
  const waiting = threads.some((thread) => thread.state === 'needsYou')
  const all: (Item | false)[] = [
    command('newThread', PencilEdit02Icon, () => newThread()),
    waiting && command('nextNeedsYou', Notification01Icon, openNextWaiting),
    {
      ...command('showBoard', KIND_INFO.board.icon, () => useLayout.getState().show('board')),
      id: 'board',
    },
    plainAction('project', 'Add a project', FolderAddIcon, () => openAddProject()),
    command('toggleSidebar', LayoutLeftIcon, toggleSidebar),
    // The menu's "Settings…" promises a window; here it's just where to go.
    { ...command('settings', Settings01Icon, () => openSettings()), label: 'Settings' },
    command('keyboardShortcuts', KeyboardIcon, () => openSettings('keyboard')),
    updatable && command('checkForUpdates', Refresh01Icon),
    isMuted(useNotePrefs.getState())
      ? plainAction('unmute', 'Unmute notifications', Notification01Icon, unmute)
      : plainAction('mute', 'Mute notifications for an hour', NotificationOff01Icon, muteForAnHour),
  ]
  return all.filter((item) => item !== false)
}

function cards({ cardCommands, anchor, projects }: ActionContext): Item[] {
  const commands = CARD_ACTIONS.filter((each) => cardCommands.includes(each.command)).map((each) =>
    command(each.command, each.icon),
  )
  const kinds = TOOL_KINDS.filter(
    (kind) => kind !== 'board' && anchor !== undefined && kindApplies(kind, anchor, projects),
  ).map((kind) =>
    command(SHOW_COMMAND[kind], KIND_INFO[kind].icon, () => useLayout.getState().show(kind)),
  )
  const presets = PRESET_IDS.filter(
    (preset) =>
      !anchor || PRESETS[preset].kinds.every((kind) => kindApplies(kind, anchor, projects)),
  ).map((preset): Item => ({
    id: `preset:${preset}`,
    group: 'Actions',
    label: PRESETS[preset].label,
    lead: { type: 'icon', icon: DashboardSquare01Icon },
    aside: ['Thread', ...PRESETS[preset].kinds.map((kind) => KIND_INFO[kind].label)].join(' · '),
    run: () => useLayout.getState().applyPreset(preset),
  }))
  return [...commands, ...kinds, ...presets]
}

/** What the thread being shown offers, as its `⋯` menu does; each names the thread. */
function onThread({ anchor: thread, anchorDone, projects }: ActionContext): Item[] {
  if (!thread) return []
  const plain = projects.find((project) => project.id === thread.project)?.defaultBranch === null
  // A goal reads the project's own checkout, and a merged thread's worktree is gone.
  const ownCheckout = thread.kind !== 'goal' && thread.line?.stage !== 'done'
  const { pr, gate } = thread.line ?? {}
  const title = oneLine(thread.title)
  // Each names the thread it acts on, which the palette doesn't otherwise show.
  const action = (id: string, label: string, icon: IconSvgElement, run: () => void): Item => ({
    ...plainAction(id, label, icon, run),
    aside: title,
  })
  const all: (Item | false)[] = [
    action('thread:rename', 'Rename thread', TextIcon, () => askRename(thread.id)),
    thread.pinnedAt === null
      ? action('thread:pin', 'Pin thread', PinIcon, () => togglePin([thread]))
      : action('thread:unpin', 'Unpin thread', PinOffIcon, () => togglePin([thread])),
    thread.state === 'running' && action('thread:stop', 'Stop', StopIcon, () => stop([thread.id])),
    gate?.type === 'ship' &&
      action('thread:ship', 'Ship change', Rocket01Icon, () => ship(thread.id)),
    gate?.type === 'merge' &&
      action(
        'thread:merge',
        pr ? 'Squash and merge' : `Merge into ${thread.worktree.target}`,
        GitMergeIcon,
        () => merge(thread.id),
      ),
    pr
      ? action('thread:pr', 'Open pull request', GitPullRequestIcon, () => window.open(pr.url))
      : false,
    ownCheckout &&
      !plain &&
      action('thread:branch', 'Copy branch name', Copy01Icon, () => {
        void window.ferro.copyText(thread.worktree.branch)
      }),
    ownCheckout &&
      action('thread:reveal', 'Reveal in Finder', FolderOpenIcon, () => {
        void window.ferro.revealPath(thread.worktree.path)
      }),
    anchorDone &&
      action('thread:archive', 'Archive thread', Archive02Icon, () => void archive([thread.id])),
    action('thread:delete', 'Delete thread…', Delete02Icon, () => askDelete([thread.id])),
  ]
  return all.filter((item) => item !== false)
}

/** Every action that can run now, the general ones first. */
export function actions(context: ActionContext): Item[] {
  return [...general(context), ...cards(context), ...onThread(context)]
}

/** A new thread in each project, offered once the user types, so they don't crowd the list. */
export function newThreadIn(projects: readonly Project[]): Item[] {
  return projects
    .filter((project) => !project.missing && !project.scratch)
    .map((project) => ({
      id: `new-in:${project.id}`,
      group: 'Actions' as const,
      label: `New thread in ${project.name}`,
      lead: { type: 'project' as const, project },
      run: () => newThread(project.id),
    }))
}
