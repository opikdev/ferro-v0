import {
  CommandLineIcon,
  FileDiffIcon,
  FolderTreeIcon,
  Message01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import type { CardKind } from './tabs'

interface KindInfo {
  label: string
  icon: IconSvgElement
  purpose: string
  /** What the card shows before it has anything, and how it gets something. */
  empty: { title: string; hint: string }
}

export const CARD_KINDS: readonly CardKind[] = ['thread', 'changes', 'files', 'terminal']

export const KIND_INFO: Readonly<Record<CardKind, KindInfo>> = {
  thread: {
    label: 'Thread',
    icon: Message01Icon,
    purpose: 'Talk to your agents',
    empty: { title: 'No thread open', hint: 'Threads you start or open show here.' },
  },
  changes: {
    label: 'Changes',
    icon: FileDiffIcon,
    purpose: 'Review edits turn by turn',
    empty: { title: 'No changes yet', hint: "Edits from this card's thread show here." },
  },
  files: {
    label: 'Files',
    icon: FolderTreeIcon,
    purpose: 'Browse the worktree',
    empty: { title: 'No worktree yet', hint: 'A thread working on a task gets one.' },
  },
  terminal: {
    label: 'Terminal',
    icon: CommandLineIcon,
    purpose: 'Run commands in the worktree',
    empty: { title: 'No shell yet', hint: "Opens in the thread's worktree." },
  },
}
