import type { Project, ProjectColor } from '@ferro/protocol'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

/** Eight colours of one lightness, told apart at a glance on graphite. */
export const TILE_COLORS: Record<ProjectColor, string> = {
  sky: '#8cc4ee',
  amber: '#ecb45f',
  violet: '#b49cf8',
  lime: '#c3ee70',
  rose: '#ef8d84',
  teal: '#6fd8c8',
  sand: '#d8c6a0',
  pink: '#f19ad0',
}

/** Names for the colour picker, in the palette's order. */
export const TILE_COLOR_NAMES: Record<ProjectColor, string> = {
  sky: 'Sky',
  amber: 'Amber',
  violet: 'Violet',
  lime: 'Lime',
  rose: 'Rose',
  teal: 'Teal',
  sand: 'Sand',
  pink: 'Pink',
}

/** A project's letters on its colour, the way threads are told apart by project. */
export function ProjectTile({
  project,
  small = false,
}: {
  /** No `scratch` is a project the user added. */
  project: Pick<Project, 'color' | 'letters'> & { scratch?: boolean }
  small?: boolean
}) {
  if (project.scratch) return <NoProjectTile small={small} />
  const pair = project.letters.length > 1
  return (
    <Avatar
      aria-hidden
      className={cn('flex-none after:hidden', small ? 'size-4 rounded-xs' : 'size-4.5 rounded-sm')}
      style={{ background: TILE_COLORS[project.color] }}
    >
      <AvatarFallback
        className={cn(
          'rounded-[inherit] bg-transparent font-semibold tracking-[-0.04em] text-background',
          small ? (pair ? 'text-[8px]' : 'text-[9.5px]') : pair ? 'text-[9px]' : 'text-[10.5px]',
        )}
      >
        {project.letters}
      </AvatarFallback>
    </Avatar>
  )
}

/** "No project": an empty tile, the place a project's would be. */
export function NoProjectTile({ small = false }: { small?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex-none border border-dashed border-muted-foreground',
        small ? 'size-4 rounded-xs' : 'size-4.5 rounded-sm',
      )}
    />
  )
}
