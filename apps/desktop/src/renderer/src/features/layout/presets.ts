import type { ToolKind } from './tabs'

export type Preset = 'review' | 'ship' | 'dev'
export const PRESET_IDS: readonly Preset[] = ['review', 'ship', 'dev']

/** Tool layouts for a job, in the column's ⋯ menu and the palette. */
export const PRESETS: Readonly<Record<Preset, { label: string; kinds: readonly ToolKind[] }>> = {
  review: { label: 'Lay out tools to review', kinds: ['changes'] },
  ship: { label: 'Lay out tools to ship', kinds: ['changes', 'shell'] },
  dev: { label: 'Lay out tools to develop', kinds: ['preview', 'shell'] },
}
