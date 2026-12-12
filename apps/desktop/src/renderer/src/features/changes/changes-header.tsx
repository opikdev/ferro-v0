import type { FileChange, Thread } from '@ferro/protocol'
import {
  ArrowDown01Icon,
  ListChevronsDownUpIcon,
  ExpandParagraphIcon,
  MoreHorizontalIcon,
} from '@hugeicons/core-free-icons'

import { Icon, IconAction } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

import { CommitsPicker } from './commits-picker'
import type { ReviewState } from './file-header'
import { FileList } from './file-list'
import { type ChangesPlace, type CommitRange, type ScopeName } from './selection'
import { setViewPrefs, useViewPrefs } from './view-prefs'

const SCOPES = [
  { value: 'turn', label: 'This turn' },
  { value: 'uncommitted', label: 'Uncommitted' },
  { value: 'branch', label: 'Branch' },
] as const satisfies readonly { value: ScopeName; label: string }[]

const VIEWS = [
  { value: 'unified', label: 'Unified' },
  { value: 'split', label: 'Split' },
] as const

/** The card's keys, as the `⋯` menu lists them. */
export const KEYS = [
  ['J', 'Next file'],
  ['K', 'Previous file'],
  [']', 'Next change'],
  ['[', 'Previous change'],
  ['V', 'Mark the file viewed'],
  ['C', 'Comment on the picked lines'],
  ['U', 'Unified or split'],
  ['⌘⇧↵', 'Send the comments'],
] as const

interface ChangesHeaderProps {
  thread: Thread
  place: ChangesPlace
  onScope: (scope: ScopeName) => void
  onCommits: (range: CommitRange) => void
  files: readonly FileChange[]
  hidden: number
  reviews: ReadonlyMap<string, ReviewState>
  current: string | null
  onPick: (path: string) => void
  /** The card is too narrow for the side list, so the files open from here. */
  listInHeader: boolean
  /** The card is wide enough for two columns of code. */
  canSplit: boolean
  /** Whether any file shows its lines, so the fold button folds rather than unfolds. */
  anyOpen: boolean
  onFoldAll: (folded: boolean) => void
  onMarkAllViewed: (() => void) | undefined
}

/** Which changes, how many lines, and how to see them. */
export function ChangesHeader({
  thread,
  place,
  onScope,
  onCommits,
  files,
  hidden,
  reviews,
  current,
  onPick,
  listInHeader,
  canSplit,
  anyOpen,
  onFoldAll,
  onMarkAllViewed,
}: ChangesHeaderProps) {
  const prefs = useViewPrefs()
  const totals = files.reduce(
    (sum, file) => ({ added: sum.added + file.added, removed: sum.removed + file.removed }),
    { added: 0, removed: 0 },
  )

  return (
    <div className="flex flex-none flex-wrap items-center gap-x-1 gap-y-1.5 px-1.5 pb-1.5">
      <ToggleGroup
        aria-label="Changes to show"
        value={[place.scope]}
        onValueChange={(pressed) => {
          // Pressing the chosen segment again would leave none chosen.
          const next = SCOPES.find((scope) => pressed.includes(scope.value))
          if (next) onScope(next.value)
        }}
      >
        {SCOPES.map((scope) => (
          <ToggleGroupItem key={scope.value} value={scope.value}>
            {scope.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <CommitsPicker
        thread={thread.id}
        chosen={place.scope === 'commits' ? place.commits : null}
        onChoose={onCommits}
      />
      <span className="flex-1" />
      {listInHeader && files.length > 1 && (
        <Popover>
          <PopoverTrigger
            render={<Button variant="ghost" size="pick" className="text-subtle-foreground" />}
          >
            {files.length} files
            <Icon icon={ArrowDown01Icon} />
          </PopoverTrigger>
          <PopoverContent align="end" className="h-80 w-72 gap-0 px-0 pt-1.5 pb-0">
            <FileList files={files} reviews={reviews} current={current} onPick={onPick} />
          </PopoverContent>
        </Popover>
      )}
      {files.length > 0 && (
        <span className="px-1 font-mono text-[12px] tracking-normal whitespace-nowrap">
          <span className="text-primary">+{totals.added}</span>{' '}
          <span className="text-destructive">−{totals.removed}</span>
        </span>
      )}
      {hidden > 0 && (
        <span className="text-[12px] whitespace-nowrap text-faint">{hidden} hidden</span>
      )}
      {canSplit && files.length > 0 && (
        <ToggleGroup
          aria-label="How diffs show"
          value={[prefs.diffStyle]}
          onValueChange={(pressed) => {
            const next = VIEWS.find((view) => pressed.includes(view.value))
            if (next) setViewPrefs({ diffStyle: next.value })
          }}
        >
          {VIEWS.map((view) => (
            <ToggleGroupItem key={view.value} value={view.value}>
              {view.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {files.length > 0 && (
        <IconAction
          icon={anyOpen ? ListChevronsDownUpIcon : ExpandParagraphIcon}
          label={anyOpen ? 'Fold all files' : 'Unfold all files'}
          onClick={() => onFoldAll(anyOpen)}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label="Changes options" />}
        >
          <Icon icon={MoreHorizontalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {onMarkAllViewed && (
            <>
              <DropdownMenuItem onClick={onMarkAllViewed}>Mark all files viewed</DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuCheckboxItem
            checked={prefs.hideTests}
            onCheckedChange={(hideTests) => setViewPrefs({ hideTests })}
          >
            Hide tests
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={prefs.hideGenerated}
            onCheckedChange={(hideGenerated) => setViewPrefs({ hideGenerated })}
          >
            Hide lockfiles and generated files
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={prefs.hideWhitespace}
            onCheckedChange={(hideWhitespace) => setViewPrefs({ hideWhitespace })}
          >
            Hide whitespace changes
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={prefs.nextAfterViewed}
            onCheckedChange={(nextAfterViewed) => setViewPrefs({ nextAfterViewed })}
          >
            Move to the next file when viewed
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Keys</DropdownMenuLabel>
            {KEYS.map(([key, what]) => (
              <p
                key={key}
                className="flex items-center justify-between gap-3 px-2.5 py-1 text-[12.5px] text-subtle-foreground"
              >
                {what}
                <Kbd>{key}</Kbd>
              </p>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
