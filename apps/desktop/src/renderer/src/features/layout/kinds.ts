import {
  AiChat02Icon,
  CommandLineIcon,
  FileDiffIcon,
  FolderTreeIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import type { CardKind } from './tabs'

interface KindInfo {
  label: string
  icon: IconSvgElement
  purpose: string
}

export const CARD_KINDS: readonly CardKind[] = ['thread', 'changes', 'files', 'terminal']

export const KIND_INFO: Readonly<Record<CardKind, KindInfo>> = {
  thread: { label: 'Thread', icon: AiChat02Icon, purpose: 'The conversation with your agents' },
  changes: { label: 'Changes', icon: FileDiffIcon, purpose: 'What changed, by turn or branch' },
  files: { label: 'Files', icon: FolderTreeIcon, purpose: "The worktree's files" },
  terminal: { label: 'Terminal', icon: CommandLineIcon, purpose: 'A shell in the worktree' },
}
