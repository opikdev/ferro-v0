import { create } from 'zustand'

import { useLayout } from '@/features/layout/store'

export const useSidebar = create<{ open: boolean }>()(() => ({ open: true }))

/** The sidebar steps aside while a card is maximized, and comes back with the other cards. */
export function useSidebarShown(): boolean {
  const open = useSidebar((sidebar) => sidebar.open)
  const maximized = useLayout((layout) => layout.maximized)
  return open && maximized === null
}

/** Showing the sidebar while a card is maximized restores the other cards too. */
export function toggleSidebar(): void {
  const { maximized, toggleMaximized } = useLayout.getState()
  if (maximized !== null) {
    toggleMaximized(maximized)
    useSidebar.setState({ open: true })
    return
  }
  useSidebar.setState((sidebar) => ({ open: !sidebar.open }))
}
