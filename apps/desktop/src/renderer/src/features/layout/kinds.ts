import type { Project, Thread } from '@ferro/protocol'
import {
  CommandLineIcon,
  FileDiffIcon,
  FolderTreeIcon,
  Globe02Icon,
  KanbanIcon,
  PlusSignIcon,
  ServerStack01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import type { CommandId } from '../../../../shared/commands'
import type { ToolKind } from './tabs'

interface KindInfo {
  label: string
  icon: IconSvgElement
  purpose: string
  /** What the card shows before it has anything, and how it gets something. */
  empty: { title: string; hint: string }
}

/** Kinds that show a thread's worktree, which a goal doesn't have: its tasks each do. */
export const WORKTREE_KINDS: ReadonlySet<ToolKind> = new Set([
  'changes',
  'files',
  'shell',
  'devServer',
  'preview',
])

/**
 * Whether `kind` can show anything for `thread`: a goal has no worktree, a plain folder no
 * changes, and the new-thread screen (`null`) has only the Board.
 */
export function kindApplies(
  kind: ToolKind,
  thread: Pick<Thread, 'kind' | 'project'> | null,
  projects: readonly Project[],
): boolean {
  if (thread === null) return kind === 'board'
  if (thread.kind === 'goal' && WORKTREE_KINDS.has(kind)) return false
  const plain = projects.find((project) => project.id === thread.project)?.defaultBranch === null
  return !(plain && kind === 'changes')
}

/** In header and ⌘⌥1–6 order: review first, then the worktree, then the project's tasks. */
export const TOOL_KINDS: readonly ToolKind[] = [
  'changes',
  'files',
  'shell',
  'devServer',
  'preview',
  'board',
]

export function isToolKind(value: unknown): value is ToolKind {
  return TOOL_KINDS.some((kind) => kind === value)
}

export const KIND_INFO: Readonly<Record<ToolKind, KindInfo>> = {
  board: {
    label: 'Board',
    icon: KanbanIcon,
    purpose: "Follow the project's tasks",
    empty: { title: 'Nothing on the board', hint: "The thread's project shows here." },
  },
  changes: {
    label: 'Changes',
    icon: FileDiffIcon,
    purpose: 'Review edits turn by turn',
    empty: { title: 'No changes yet', hint: "The thread's edits show here." },
  },
  files: {
    label: 'Files',
    icon: FolderTreeIcon,
    purpose: 'Browse the worktree',
    empty: { title: 'No worktree yet', hint: 'A thread working on a task gets one.' },
  },
  shell: {
    label: 'Terminal',
    icon: CommandLineIcon,
    purpose: 'Run commands in the worktree',
    empty: { title: 'No terminal yet', hint: "Opens in the thread's worktree." },
  },
  devServer: {
    label: 'Dev server',
    icon: ServerStack01Icon,
    purpose: "Run the project's dev script",
    empty: { title: 'No dev server yet', hint: 'Runs on its own port for each thread.' },
  },
  preview: {
    label: 'Browser',
    icon: Globe02Icon,
    purpose: "See the thread's app, or any site",
    empty: { title: 'Nothing to show yet', hint: "Opens the thread's dev server, or any site." },
  },
}

/** A tab still picking its tool. */
const PICKER_INFO = {
  label: 'New tab',
  icon: PlusSignIcon,
  purpose: 'Pick a tool for this tab',
} as const

/** How a tab names itself: its tool, or a new tab while the user picks one. */
export function tabInfo(kind: ToolKind | null): Pick<KindInfo, 'label' | 'icon' | 'purpose'> {
  return kind === null ? PICKER_INFO : KIND_INFO[kind]
}

/** The command that shows each tool, so menus and tooltips give its keys. */
export const SHOW_COMMAND: Readonly<Record<ToolKind, CommandId>> = {
  changes: 'showChanges',
  files: 'showFiles',
  shell: 'showShell',
  devServer: 'showDevServer',
  preview: 'showPreview',
  board: 'showBoard',
}
