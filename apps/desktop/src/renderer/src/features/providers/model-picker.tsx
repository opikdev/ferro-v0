import { Autocomplete } from '@base-ui/react/autocomplete'
import type { Agent, ProviderInfo } from '@ferro/protocol'
import {
  ArrowDown01Icon,
  Search01Icon,
  StarIcon,
  Tick02Icon,
  UserIcon,
} from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { buttonVariants } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentTile } from '@/features/agents/agent-tile'
import { cn } from '@/lib/utils'

import { EffortFixed, EffortSlider } from './effort-slider'
import { EFFORT_NAMES, PROVIDER_NAMES } from './names'
import {
  type PickerRow,
  type PickerSection,
  type PickerTab,
  pickerSections,
  pickerTabs,
} from './picker-sections'
import { ProviderLogo } from './provider-logo'
import { type ModelChoice, effortFor, toggleStar, usable, useProviders } from './store'

/** The user's agents to pick from first; picking one fills the model from its setup. */
interface AgentChoice {
  list: readonly Agent[]
  chosen: string | null
  onChoose: (agent: Agent | null) => void
}

/** A "Your default" choice, for a setup that leaves the model to the user's default. */
interface DefaultChoice {
  chosen: boolean
  onChoose: () => void
}

const ROW =
  'flex min-h-11 w-full cursor-default items-center gap-2.5 rounded-md px-2 py-1 text-left data-highlighted:bg-hover'

/**
 * The composer's one chip for which agent and model run the thread, and how hard it thinks. Its
 * popover keeps one provider in view beside a rail of the rest, searches them all, and keeps
 * starred models, each at its effort, one click away.
 */
export function ModelPicker({
  providers,
  choice,
  onChoose,
  agents,
  fallback,
}: {
  providers: readonly ProviderInfo[]
  choice: ModelChoice
  onChoose: (choice: ModelChoice) => void
  agents?: AgentChoice
  fallback?: DefaultChoice
}) {
  const ready = usable(providers)
  const allStarred = useProviders((state) => state.starred)
  const starred = allStarred.filter((star) => ready.some((each) => each.provider === star.provider))
  const agentList = agents?.list ?? []
  const chosenAgent = agentList.find((agent) => agent.name === agents?.chosen)
  const model = ready
    .find((provider) => provider.provider === choice.provider)
    ?.models.find((each) => each.id === choice.model)
  const tabs = pickerTabs({ providers: ready, agents: agentList, starred })
  const home: PickerTab = chosenAgent ? 'agents' : choice.provider

  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PickerTab>(home)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const shownTab = tabs.includes(tab) ? tab : choice.provider
  const sections = pickerSections({
    providers: ready,
    agents: agentList,
    starred,
    tab: shownTab,
    query,
    withDefault: fallback !== undefined,
  })
  const showEffort = !fallback?.chosen && model !== undefined
  const levels = showEffort && model.efforts.length > 1 ? model.efforts : []

  const pick = (row: PickerRow) => {
    switch (row.kind) {
      case 'default':
        fallback?.onChoose()
        break
      case 'agent':
        agents?.onChoose(row.agent)
        break
      case 'model':
        // An agent stays picked: its model can be changed for this thread.
        onChoose({
          provider: row.provider.provider,
          model: row.model.id,
          effort: effortFor(row.model, row.starredAt === undefined ? choice.effort : row.starredAt),
        })
    }
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Tab' && tabs.length > 0) {
      event.preventDefault()
      const at = tabs.indexOf(shownTab)
      const next = tabs[(at + (event.shiftKey ? -1 : 1) + tabs.length) % tabs.length]
      if (next) setTab(next)
      setQuery('')
    } else if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      query === '' &&
      levels.length > 0
    ) {
      event.preventDefault()
      // With no level set yet, → picks the first.
      const at = choice.effort ? levels.indexOf(choice.effort) : -1
      const next = levels[at + (event.key === 'ArrowRight' ? 1 : -1)]
      if (next) onChoose({ ...choice, effort: next })
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setTab(home)
          setQuery('')
        }
      }}
    >
      <PopoverTrigger
        aria-label="Model and effort"
        className={cn(buttonVariants({ variant: 'ghost', size: 'pick' }), 'max-w-65')}
      >
        {chosenAgent && (
          <>
            <AgentTile agent={chosenAgent} small />
            <span className="flex-none">{chosenAgent.name}</span>
          </>
        )}
        {fallback?.chosen ? (
          'Your default'
        ) : (
          <>
            {!chosenAgent && <ProviderLogo provider={choice.provider} />}
            <span className={cn('min-w-0 truncate', chosenAgent && 'text-muted-foreground')}>
              {model?.name ?? choice.model}
            </span>
            {choice.effort && (
              <span className="flex-none text-muted-foreground">{EFFORT_NAMES[choice.effort]}</span>
            )}
          </>
        )}
        <Icon icon={ArrowDown01Icon} />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        initialFocus={search}
        className="h-96 w-84 gap-0 overflow-hidden p-0"
      >
        <div className="flex min-h-0 flex-1">
          {tabs.length > 0 && (
            <nav
              aria-label="Providers"
              className="flex w-12 flex-none flex-col gap-0.5 overflow-y-auto border-r border-border p-1.5"
            >
              {tabs.map((each, index) => (
                <RailTab
                  key={each}
                  tab={each}
                  active={query === '' && each === shownTab}
                  inUse={each === home}
                  divided={index > 0 && tabs[index - 1] === 'agents' && each !== 'agents'}
                  onPick={() => {
                    setTab(each)
                    setQuery('')
                  }}
                />
              ))}
            </nav>
          )}
          <Autocomplete.Root
            inline
            open
            mode="none"
            autoHighlight="always"
            items={sections}
            value={query}
            onValueChange={setQuery}
            itemToStringValue={rowText}
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex h-9.5 flex-none items-center gap-2 border-b border-border px-3 text-faint">
                <Icon icon={Search01Icon} />
                <Autocomplete.Input
                  ref={search}
                  aria-label={agentList.length > 0 ? 'Search models and agents' : 'Search models'}
                  placeholder={agentList.length > 0 ? 'Search models and agents' : 'Search models'}
                  onKeyDown={onKeyDown}
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
                />
              </div>
              {sections.length === 0 && (
                <p className="px-4 py-6 text-center text-faint">Nothing matches “{query}”.</p>
              )}
              <Autocomplete.List className="min-h-0 flex-1 overflow-y-auto p-1 empty:hidden">
                {(section: PickerSection) => (
                  <Autocomplete.Group key={section.value} items={section.items}>
                    {section.label !== null && (
                      <Autocomplete.GroupLabel className="flex items-center justify-between gap-1.5 px-2 pt-2 pb-0.75 text-[11.5px] text-faint">
                        <span className="flex items-center gap-1.5">
                          {query !== '' && section.provider && (
                            <ProviderLogo provider={section.provider} className="size-3" />
                          )}
                          {section.label}
                        </span>
                        {query === '' && section.value === shownTab && shownTab !== 'agents' && (
                          <span>
                            {section.items.length === 1
                              ? '1 model'
                              : `${section.items.length} models`}
                          </span>
                        )}
                      </Autocomplete.GroupLabel>
                    )}
                    <Autocomplete.Collection>
                      {(row: PickerRow) => (
                        <Row
                          key={rowKey(row)}
                          row={row}
                          choice={choice}
                          agentChosen={agents?.chosen ?? null}
                          defaultChosen={fallback?.chosen ?? false}
                          showLogo={
                            query !== '' || (row.kind === 'model' && row.starredAt !== undefined)
                          }
                          onPick={() => pick(row)}
                        />
                      )}
                    </Autocomplete.Collection>
                  </Autocomplete.Group>
                )}
              </Autocomplete.List>
            </div>
          </Autocomplete.Root>
        </div>
        {levels.length > 0 ? (
          <EffortSlider
            levels={levels}
            effort={choice.effort}
            onChange={(effort) => onChoose({ ...choice, effort })}
          />
        ) : (
          showEffort && <EffortFixed only={model.efforts[0]} />
        )}
      </PopoverContent>
    </Popover>
  )
}

/** A tab on the rail: a logo, its name on hover, and a dot on the one in use. */
function RailTab({
  tab,
  active,
  inUse,
  divided,
  onPick,
}: {
  tab: PickerTab
  active: boolean
  inUse: boolean
  divided: boolean
  onPick: () => void
}) {
  const name = tab === 'starred' ? 'Starred' : tab === 'agents' ? 'Agents' : PROVIDER_NAMES[tab]
  return (
    <>
      {divided && <span aria-hidden className="mx-0.5 my-1 h-px flex-none bg-border" />}
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={name}
              aria-pressed={active}
              // Keeps the caret in the search, so typing carries on after a click.
              onMouseDown={(event) => event.preventDefault()}
              onClick={onPick}
              className={cn(
                'relative grid h-8.5 w-9 flex-none place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground',
                active && 'bg-selected text-foreground',
              )}
            />
          }
        >
          {tab === 'starred' ? (
            <Icon icon={StarIcon} size="md" className="text-attention" />
          ) : tab === 'agents' ? (
            <Icon icon={UserIcon} size="md" />
          ) : (
            <ProviderLogo provider={tab} className="size-4" />
          )}
          {inUse && (
            <span
              aria-hidden
              className="absolute top-1.25 right-1 size-1.25 rounded-full bg-primary"
            />
          )}
        </TooltipTrigger>
        <TooltipContent side="right">{name}</TooltipContent>
      </Tooltip>
    </>
  )
}

function Row({
  row,
  choice,
  agentChosen,
  defaultChosen,
  showLogo,
  onPick,
}: {
  row: PickerRow
  choice: ModelChoice
  agentChosen: string | null
  defaultChosen: boolean
  showLogo: boolean
  onPick: () => void
}) {
  if (row.kind === 'default') {
    return (
      <Autocomplete.Item value={row} onClick={onPick} className={cn(ROW, 'min-h-9')}>
        <span className="flex-1 text-foreground">Your default</span>
        {defaultChosen && <Icon icon={Tick02Icon} className="text-primary" />}
      </Autocomplete.Item>
    )
  }
  if (row.kind === 'agent') {
    const { agent } = row
    return (
      <Autocomplete.Item value={row} onClick={onPick} className={ROW}>
        {agent ? (
          <AgentTile agent={agent} small />
        ) : (
          <span className="grid size-4 flex-none place-items-center rounded-sm bg-selected text-[10px] text-muted-foreground">
            –
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-foreground">{agent?.name ?? 'No agent'}</span>
          <span className="block truncate text-[11.5px] text-faint">
            {agent ? agent.description : 'Just the model you pick'}
          </span>
        </span>
        {(agent?.name ?? null) === agentChosen && (
          <Icon icon={Tick02Icon} className="text-primary" />
        )}
      </Autocomplete.Item>
    )
  }
  return (
    <ModelRow
      row={row}
      choice={choice}
      defaultChosen={defaultChosen}
      showLogo={showLogo}
      onPick={onPick}
    />
  )
}

/** A model: its name over the provider's line on it, a tick when in use, and a star. */
function ModelRow({
  row,
  choice,
  defaultChosen,
  showLogo,
  onPick,
}: {
  row: Extract<PickerRow, { kind: 'model' }>
  choice: ModelChoice
  defaultChosen: boolean
  showLogo: boolean
  onPick: () => void
}) {
  const { provider, model, starredAt } = row
  const isStarred = useProviders((state) =>
    state.starred.some((each) => each.provider === provider.provider && each.model === model.id),
  )
  const pair = starredAt !== undefined
  const inUse = choice.provider === provider.provider && choice.model === model.id
  const chosen = !defaultChosen && inUse && (!pair || starredAt === choice.effort)
  const detail = pair ? PROVIDER_NAMES[provider.provider] : model.description
  return (
    <Autocomplete.Item
      value={row}
      onClick={onPick}
      title={model.description ? `${model.name}: ${model.description}` : model.name}
      className={cn(ROW, 'group/row')}
    >
      {showLogo && <ProviderLogo provider={provider.provider} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-foreground">
          <span className="truncate">{model.name}</span>
          {pair && starredAt && <Tag>{EFFORT_NAMES[starredAt]}</Tag>}
          {!pair && provider.models[0]?.id === model.id && <Tag>default</Tag>}
        </span>
        {detail && <span className="block truncate text-[11.5px] text-faint">{detail}</span>}
      </span>
      {chosen && <Icon icon={Tick02Icon} className="text-primary" />}
      <button
        type="button"
        aria-label={isStarred ? `Unstar ${model.name}` : `Star ${model.name} with its effort`}
        title={isStarred ? 'Unstar' : 'Star with its effort'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          // Starring isn't picking.
          event.stopPropagation()
          toggleStar({
            provider: provider.provider,
            model: model.id,
            effort: effortFor(model, inUse ? choice.effort : (starredAt ?? choice.effort)),
          })
        }}
        className={cn(
          'grid size-5.5 flex-none place-items-center rounded-md hover:bg-selected',
          isStarred
            ? 'text-attention'
            : 'text-faint opacity-0 group-hover/row:opacity-100 group-data-highlighted/row:opacity-100 hover:text-foreground',
        )}
      >
        <Icon icon={StarIcon} />
      </button>
    </Autocomplete.Item>
  )
}

function Tag({ children }: { children: string }) {
  return (
    <span className="flex-none rounded-xs bg-hover px-1.25 text-[10.5px] text-subtle-foreground">
      {children}
    </span>
  )
}

function rowText(row: PickerRow): string {
  switch (row.kind) {
    case 'model':
      return row.model.name
    case 'agent':
      return row.agent?.name ?? 'No agent'
    case 'default':
      return 'Your default'
  }
}

function rowKey(row: PickerRow): string {
  switch (row.kind) {
    case 'model':
      return `${row.provider.provider}/${row.model.id}/${row.starredAt ?? ''}`
    case 'agent':
      return `agent/${row.agent ? `${row.agent.scope}/${row.agent.name}` : ''}`
    case 'default':
      return 'default'
  }
}
