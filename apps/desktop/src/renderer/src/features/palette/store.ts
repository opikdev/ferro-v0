import { create } from 'zustand'

import { focusedColumn } from '@/features/layout/columns'
import { useLayout } from '@/features/layout/store'
import { openThread, useThreads } from '@/features/threads/store'

interface PaletteState {
  open: boolean
  /** What the search starts with when it opens, such as a mode's prefix. */
  initial: string
}

export const usePalette = create<PaletteState>()(() => ({ open: false, initial: '' }))

export function setPaletteOpen(open: boolean): void {
  usePalette.setState({ open })
}

export function togglePalette(): void {
  usePalette.setState((state) => ({ open: !state.open, initial: '' }))
}

/** Opens the palette searching with `initial`, or closes it when it already does. */
export function togglePaletteWith(initial: string): void {
  usePalette.setState((state) => ({
    open: !(state.open && state.initial === initial),
    initial,
  }))
}

/** Opens the next thread waiting for the user, newest first, after the one shown. */
export function openNextWaiting(): void {
  const { threads } = useThreads.getState()
  const current = focusedColumn(useLayout.getState()).thread
  const waiting = threads
    .filter((thread) => thread.state === 'needsYou')
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
  const next = waiting[(waiting.findIndex((thread) => thread.id === current) + 1) % waiting.length]
  if (next) openThread(next.id)
}
