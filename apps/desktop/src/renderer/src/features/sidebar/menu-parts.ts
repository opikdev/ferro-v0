import type { ComponentType, ReactNode } from 'react'

import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'

/** Which kind of menu the items are drawn in: right-click or a `⋯` button. */
export type MenuKind = 'context' | 'dropdown'

interface MenuParts {
  Item: ComponentType<{
    children?: ReactNode
    onClick?: () => void
    closeOnClick?: boolean
    variant?: 'default' | 'destructive'
  }>
  Separator: ComponentType
  Shortcut: ComponentType<{ children?: ReactNode }>
}

/** The same items serve both menus, so each picks its parts here by kind. */
export const MENU_PARTS: Record<MenuKind, MenuParts> = {
  context: {
    Item: ContextMenuItem,
    Separator: ContextMenuSeparator,
    Shortcut: ContextMenuShortcut,
  },
  dropdown: {
    Item: DropdownMenuItem,
    Separator: DropdownMenuSeparator,
    Shortcut: DropdownMenuShortcut,
  },
}
