import { create } from 'zustand'

interface Sidebar {
  open: boolean
  toggle: () => void
}

export const useSidebar = create<Sidebar>()((set) => ({
  open: true,
  toggle: () => set((sidebar) => ({ open: !sidebar.open })),
}))
