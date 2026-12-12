import { FolderAddIcon, FolderLibraryIcon, GitForkIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import type { AddWay } from './store'

/** The three ways to add a project, as the first run and the Add a project dialog show them. */
export const ADD_WAYS: readonly {
  way: AddWay
  label: string
  detail: string
  icon: IconSvgElement
}[] = [
  { way: 'folder', label: 'Open folder', detail: 'One on this Mac', icon: FolderAddIcon },
  { way: 'clone', label: 'Clone', detail: 'URL or owner/repo', icon: GitForkIcon },
  { way: 'new', label: 'New project', detail: 'Empty, with git', icon: FolderLibraryIcon },
]
