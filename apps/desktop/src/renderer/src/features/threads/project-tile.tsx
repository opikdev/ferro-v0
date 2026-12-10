import type { Project } from '@ferro/protocol'

import { cn } from '@/lib/utils'

/** Sky, amber, violet, lime, rose: told apart at a glance on graphite. */
const TILE_COLORS = ['#8cc4ee', '#ecb45f', '#b49cf8', '#c3ee70', '#ef8d84'] as const

function colorOf(project: Project): string {
  let hash = 0
  for (const char of project.id) hash = (hash * 31 + char.charCodeAt(0)) % TILE_COLORS.length
  return TILE_COLORS[hash] ?? TILE_COLORS[0]
}

/** A project's initial on its colour, the way threads are told apart by project. */
export function ProjectTile({ project, small = false }: { project: Project; small?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center font-semibold text-background',
        small ? 'size-4 rounded-[4px] text-[9.5px]' : 'size-4.5 rounded-[5px] text-[10.5px]',
      )}
      style={{ background: colorOf(project) }}
    >
      {project.name.charAt(0).toUpperCase()}
    </span>
  )
}
