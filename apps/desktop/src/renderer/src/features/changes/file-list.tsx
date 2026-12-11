import type { FileChange } from '@ferro/protocol'
import { CheckmarkCircle02Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { Icon } from '@/components/icon'
import { FileIcon } from '@/features/files/file-icon'
import { cn } from '@/lib/utils'

import type { ReviewState } from './file-header'

interface FileListProps {
  files: readonly FileChange[]
  reviews: ReadonlyMap<string, ReviewState>
  /** The file in view, which the list marks. */
  current: string | null
  onPick: (path: string) => void
  className?: string
}

/** The changed files, each a jump into the diff, with how many have been viewed. */
export function FileList({ files, reviews, current, onPick, className }: FileListProps) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = needle ? files.filter((file) => file.path.toLowerCase().includes(needle)) : files
  const viewed = files.filter((file) => reviews.get(file.path) === 'viewed').length
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape' && query) setQuery('')
    const [first] = shown
    if (event.key === 'Enter' && first) onPick(first.path)
  }

  return (
    <nav aria-label="Changed files" className={cn('flex min-h-0 flex-col', className)}>
      <label className="mx-1.5 flex h-7 flex-none items-center gap-1.5 rounded-md bg-raised px-2 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
        <Icon icon={Search01Icon} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Filter files"
          aria-label="Filter files"
          className="min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-faint"
        />
        {query !== '' && <ClearButton onClear={() => setQuery('')} className="-mr-1" />}
      </label>
      <p className="flex-none px-3 pt-2 pb-1 text-[11.5px] text-faint tabular-nums">
        {viewed} of {files.length} viewed
      </p>
      <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
        {shown.map((file) => (
          <li key={file.path}>
            <FileRow
              file={file}
              review={reviews.get(file.path) ?? 'unviewed'}
              current={file.path === current}
              onPick={() => onPick(file.path)}
            />
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-1.5 py-2 text-[12px] text-faint">No file matches “{query.trim()}”.</li>
        )}
      </ul>
    </nav>
  )
}

function FileRow({
  file,
  review,
  current,
  onPick,
}: {
  file: FileChange
  review: ReviewState
  current: boolean
  onPick: () => void
}) {
  const slash = file.path.lastIndexOf('/')
  return (
    <button
      type="button"
      aria-current={current}
      title={file.path}
      onClick={onPick}
      className={cn(
        'flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-[12.5px] text-subtle-foreground hover:bg-hover',
        current && 'bg-raised text-foreground',
        review === 'viewed' && !current && 'text-faint',
      )}
    >
      {review === 'viewed' ? (
        <Icon icon={CheckmarkCircle02Icon} size="md" className="text-primary" />
      ) : (
        <FileIcon name={file.path.slice(slash + 1)} />
      )}
      <span className="min-w-0 flex-1 truncate">
        <span className={cn(file.status === 'deleted' && 'line-through decoration-faint')}>
          {file.path.slice(slash + 1)}
        </span>
        {slash >= 0 && (
          <span className="ml-1.5 text-[11.5px] text-faint">{file.path.slice(0, slash)}</span>
        )}
      </span>
      {review === 'changedSince' && (
        <span
          title="Changed since you viewed it"
          className="size-1.5 flex-none rounded-full bg-primary"
        />
      )}
      {file.added + file.removed > 0 && (
        <span className="flex-none font-mono text-[11px] tracking-normal whitespace-nowrap">
          <span className="text-primary">+{file.added}</span>{' '}
          <span className="text-destructive">−{file.removed}</span>
        </span>
      )}
    </button>
  )
}
