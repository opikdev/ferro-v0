import type { FileStatus } from '@ferro/protocol'

import { cn } from '@/lib/utils'

/** Git's letters and colours: added green, modified amber, deleted red, renamed blue. */
export const STATUS: Record<FileStatus, { mark: string; label: string; color: string }> = {
  added: { mark: 'A', label: 'Added', color: 'text-progress' },
  modified: { mark: 'M', label: 'Modified', color: 'text-attention' },
  deleted: { mark: 'D', label: 'Deleted', color: 'text-destructive' },
  renamed: { mark: 'R', label: 'Renamed', color: 'text-info' },
}

/** A changed file's letter; the letter, not only its colour, says how it changed. */
export function StatusMark({ status }: { status: FileStatus }) {
  const { mark, label, color } = STATUS[status]
  return (
    <span
      title={label}
      aria-label={label}
      className={cn('w-3 flex-none text-center font-mono text-[11px]', color)}
    >
      {mark}
    </span>
  )
}
