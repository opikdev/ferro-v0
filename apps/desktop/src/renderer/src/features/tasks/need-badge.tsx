import { Badge } from '@/components/ui/badge'

import type { Need } from './progress'

/** What a waiting thread needs, as a short label in the colour of what it means. */
export function NeedBadge({ need }: { need: Need }) {
  return (
    <Badge tone={need.tone} className="h-4.5 px-1.75 text-[11px] leading-none">
      {need.label}
    </Badge>
  )
}
