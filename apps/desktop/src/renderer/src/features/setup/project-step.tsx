import { Checkbox } from '@base-ui/react/checkbox'
import type { ProjectSuggestion } from '@ferro/protocol'
import {
  FolderAddIcon,
  FolderLibraryIcon,
  GitForkIcon,
  Loading03Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useFetched } from '@/features/daemon/use-fetched'
import { type AddWay, addFolders, chooseAndAdd, openAddProject } from '@/features/projects/store'
import { shortPath } from '@/features/terminals/terminal-parts'
import { ago } from '@/features/threads/ago'
import { useNow } from '@/features/threads/now'
import { cn } from '@/lib/utils'

import { preTicked, sessionsLabel } from './suggested'

/** Rows shown before "Show all". */
const FIRST_ROWS = 4

const WAYS: readonly { way: AddWay; label: string; detail: string; icon: IconSvgElement }[] = [
  { way: 'folder', label: 'Open folder', detail: 'One on this Mac', icon: FolderAddIcon },
  { way: 'clone', label: 'Clone', detail: 'URL or owner/repo', icon: GitForkIcon },
  { way: 'new', label: 'New project', detail: 'Empty, with git', icon: FolderLibraryIcon },
]

function add(way: AddWay): void {
  if (way === 'folder') void chooseAndAdd()
  else openAddProject(way)
}

/**
 * The first project: folders the user's agent CLIs worked in lately, the busiest ticked, added
 * in one go; else the ways to add one. A folder dropped anywhere on the window works too.
 */
export function ProjectStep({
  onStart,
}: {
  /** Goes in, once an AI account is connected; until then ticked projects are only added. */
  onStart: (() => void) | null
}) {
  const fetched = useFetched('suggest', () => window.ferro.request('project.suggest', null), 0)
  const suggestions = fetched.state === 'ready' ? fetched.value : []
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [all, setAll] = useState(false)
  const [adding, setAdding] = useState(false)
  const ticked = picked ?? preTicked(suggestions)

  if (fetched.state === 'loading') {
    return (
      <>
        <p className="mt-6 flex items-center justify-center gap-2 text-[12.5px] text-faint">
          <Icon icon={Loading03Icon} className="animate-spin motion-reduce:animate-none" />
          Looking for folders you’ve worked in…
        </p>
        {onStart && <StartRow onStart={onStart} />}
      </>
    )
  }
  if (suggestions.length === 0) {
    return (
      <>
        <div className="mt-6 grid grid-cols-3 gap-1.5">
          {WAYS.map((each) => (
            <button
              key={each.way}
              type="button"
              onClick={() => add(each.way)}
              className="flex flex-col items-center gap-1.5 rounded-xl bg-raised px-2.5 py-3.5 text-subtle-foreground hover:bg-hover hover:text-foreground"
            >
              <Icon icon={each.icon} size="md" />
              <span className="font-medium text-foreground">{each.label}</span>
              <span className="text-[11.5px] text-faint">{each.detail}</span>
            </button>
          ))}
        </div>
        <DropHint />
        {onStart && <StartRow onStart={onStart} />}
      </>
    )
  }

  const shown = all ? suggestions : suggestions.slice(0, FIRST_ROWS)
  const toggle = (path: string, on: boolean) => {
    const next = new Set(ticked)
    if (on) next.add(path)
    else next.delete(path)
    setPicked(next)
  }
  const addTicked = async () => {
    setAdding(true)
    // In the list's order, so the busiest becomes the one new threads start in.
    await addFolders(suggestions.filter((each) => ticked.has(each.path)).map((each) => each.path))
    setAdding(false)
  }
  return (
    <section aria-label="Projects" className="mt-5.5 text-left">
      <div className="flex items-baseline gap-2 px-1 pb-1.5 text-[12px] text-faint">
        <span className="font-medium text-subtle-foreground">Projects</span>
        <span>optional · folders you worked in lately</span>
      </div>
      <div className="rounded-xl bg-raised p-1">
        {shown.map((each) => (
          <SuggestionRow
            key={each.path}
            suggestion={each}
            ticked={ticked.has(each.path)}
            onTick={(on) => toggle(each.path, on)}
          />
        ))}
        {!all && suggestions.length > FIRST_ROWS && (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="w-full rounded-lg px-2.5 py-1.5 text-left text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            Show all {suggestions.length}
          </button>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-0.5">
          {WAYS.map((each) => (
            <Button key={each.way} variant="ghost" onClick={() => add(each.way)}>
              <Icon icon={each.icon} />
              {each.way === 'new' ? 'New…' : `${each.label}…`}
            </Button>
          ))}
        </div>
        {onStart ? (
          <Button
            disabled={adding}
            onClick={() => {
              void addTicked().then(onStart)
            }}
          >
            Start
          </Button>
        ) : (
          ticked.size > 0 && (
            <Button disabled={adding} onClick={() => void addTicked()}>
              {ticked.size === 1 ? 'Add 1 project' : `Add ${ticked.size} projects`}
            </Button>
          )
        )}
      </div>
      <DropHint />
    </section>
  )
}

function SuggestionRow({
  suggestion,
  ticked,
  onTick,
}: {
  suggestion: ProjectSuggestion
  ticked: boolean
  onTick: (on: boolean) => void
}) {
  const now = useNow()
  return (
    <Checkbox.Root
      checked={ticked}
      onCheckedChange={onTick}
      title={suggestion.path}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-hover"
    >
      <span
        className={cn(
          'grid size-4 flex-none place-items-center rounded-[4.5px] ring-[1.5px] ring-faint ring-inset',
          ticked && 'bg-primary ring-0',
        )}
      >
        <Checkbox.Indicator>
          <Icon icon={Tick02Icon} size="sm" className="text-primary-foreground" />
        </Checkbox.Indicator>
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="flex-none text-foreground">{suggestion.name}</span>
        <span className="truncate font-mono text-[11.5px] text-faint">
          {shortPath(suggestion.path)}
        </span>
      </span>
      <span className="flex-none text-[11.5px] text-faint">
        {sessionsLabel(suggestion.sessions)} · {ago(suggestion.lastUsed, now)}
      </span>
    </Checkbox.Root>
  )
}

function DropHint() {
  return (
    <p className="mt-3 text-center text-[12px] text-faint">
      Or drop a folder anywhere on this window.
    </p>
  )
}

function StartRow({ onStart }: { onStart: () => void }) {
  return (
    <div className="mt-5 flex justify-end">
      <Button onClick={onStart}>Start</Button>
    </div>
  )
}
