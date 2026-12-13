import type { ProjectSuggestion } from '@ferro/protocol'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  ItemDescription,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFetched } from '@/features/daemon/use-fetched'
import { ADD_WAYS } from '@/features/projects/add-ways'
import { type AddWay, addFolders, chooseAndAdd, openAddProject } from '@/features/projects/store'
import { shortPath } from '@/features/terminals/terminal-parts'
import { ago } from '@/features/threads/ago'
import { useNow } from '@/features/threads/now'

import { sessionsLabel } from './suggested'

/** Rows shown before "Show all". */
const FIRST_ROWS = 4

function add(way: AddWay): void {
  if (way === 'folder') void chooseAndAdd()
  else openAddProject(way)
}

/**
 * The first projects: folders the user's agent CLIs worked in lately, none ticked until the user
 * picks, added in one go on Start; else the ways to add one. A folder dropped anywhere on the
 * window works too.
 */
export function ProjectStep({
  ticked,
  onTicked,
  onBack,
  onStart,
}: {
  /** Folders ticked so far; kept by the screen, so going Back doesn't lose them. */
  ticked: ReadonlySet<string>
  onTicked: (ticked: ReadonlySet<string>) => void
  /** Back to the previous setup page, if there is one. */
  onBack: (() => void) | null
  /** Goes in, after adding what's ticked. */
  onStart: () => void
}) {
  const fetched = useFetched('suggest', () => window.ferro.request('project.suggest', null), 0)
  const suggestions = fetched.state === 'ready' ? fetched.value : []
  const [all, setAll] = useState(false)
  const [adding, setAdding] = useState(false)

  if (fetched.state === 'loading') {
    return (
      <>
        <p className="mt-6 flex items-center justify-center gap-2 text-[12.5px] text-faint">
          <Spinner className="motion-reduce:animate-none" />
          Looking for folders you’ve worked in…
        </p>
        <Footer onBack={onBack} onStart={onStart} />
      </>
    )
  }
  if (suggestions.length === 0) {
    return (
      <>
        <ItemGroup className="mt-6 grid grid-cols-3 gap-1.5">
          {ADD_WAYS.map((each) => (
            <Item
              key={each.way}
              render={
                <button
                  type="button"
                  aria-label={`${each.label}: ${each.detail}`}
                  onClick={() => add(each.way)}
                />
              }
              className="cursor-default flex-col gap-1.5 rounded-xl border-0 bg-raised px-2.5 py-3.5 text-subtle-foreground hover:bg-hover hover:text-foreground"
            >
              <ItemMedia>
                <Icon icon={each.icon} size="md" />
              </ItemMedia>
              <ItemContent className="items-center gap-1.5">
                <ItemTitle className="text-[12.5px] text-foreground">{each.label}</ItemTitle>
                <ItemDescription className="text-center text-[11.5px] text-faint">
                  {each.detail}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
        <DropHint />
        <Footer onBack={onBack} onStart={onStart} />
      </>
    )
  }

  const shown = all ? suggestions : suggestions.slice(0, FIRST_ROWS)
  const toggle = (path: string, on: boolean) => {
    const next = new Set(ticked)
    if (on) next.add(path)
    else next.delete(path)
    onTicked(next)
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
        <span>folders you worked in lately</span>
      </div>
      <ItemGroup className="gap-0 rounded-xl bg-raised p-1">
        {shown.map((each) => (
          <SuggestionRow
            key={each.path}
            suggestion={each}
            ticked={ticked.has(each.path)}
            onTick={(on) => toggle(each.path, on)}
          />
        ))}
        {!all && suggestions.length > FIRST_ROWS && (
          <Button
            variant="ghost"
            onClick={() => setAll(true)}
            className="h-auto w-full justify-start rounded-lg px-2.5 py-1.5 text-left font-normal text-muted-foreground"
          >
            Show all {suggestions.length}
          </Button>
        )}
      </ItemGroup>
      <div className="mt-2.5 flex flex-wrap justify-center gap-0.5">
        {ADD_WAYS.map((each) => (
          <Button key={each.way} variant="ghost" onClick={() => add(each.way)}>
            <Icon icon={each.icon} />
            {each.way === 'new' ? 'New…' : `${each.label}…`}
          </Button>
        ))}
      </div>
      <DropHint />
      <Footer
        onBack={onBack}
        onStart={() => void addTicked().then(onStart)}
        disabled={adding}
        label={startLabel(ticked.size)}
      />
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
    <Tooltip>
      <TooltipTrigger
        render={
          <Item
            size="xs"
            // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- the row's text names the checkbox
            render={<label />}
            className="cursor-default flex-nowrap gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left hover:bg-hover"
          />
        }
      >
        <Checkbox checked={ticked} onCheckedChange={onTick} />
        <ItemContent className="min-w-0 flex-row items-baseline gap-2">
          <span className="flex-none text-foreground">{suggestion.name}</span>
          <span className="truncate font-mono text-[11.5px] text-faint">
            {shortPath(suggestion.path)}
          </span>
        </ItemContent>
        <ItemActions className="text-[11.5px] text-faint">
          {sessionsLabel(suggestion.sessions)} · {ago(suggestion.lastUsed, now)}
        </ItemActions>
      </TooltipTrigger>
      <TooltipContent>{suggestion.path}</TooltipContent>
    </Tooltip>
  )
}

function DropHint() {
  return (
    <p className="mt-3 text-center text-[12px] text-faint">
      Or drop a folder anywhere on this window.
    </p>
  )
}

/** Start says what it adds on the way, so a ticked folder is never a surprise. */
function startLabel(ticked: number): string {
  if (ticked === 0) return 'Start'
  return ticked === 1 ? 'Add 1 and start' : `Add ${ticked} and start`
}

function Footer({
  onBack,
  onStart,
  disabled = false,
  label = 'Start',
}: {
  onBack: (() => void) | null
  onStart: () => void
  disabled?: boolean
  label?: string
}) {
  return (
    <div className="mt-5 flex items-center justify-between">
      {onBack ? (
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      ) : (
        <span />
      )}
      <Button disabled={disabled} onClick={onStart}>
        {label}
      </Button>
    </div>
  )
}
