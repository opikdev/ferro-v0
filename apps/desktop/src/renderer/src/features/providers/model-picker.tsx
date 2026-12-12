import type { ProviderInfo, ProviderModel, Agent } from '@ferro/protocol'
import { ArrowDown01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AgentTile } from '@/features/agents/agent-tile'
import { cn } from '@/lib/utils'

import { PROVIDER_NAMES, EFFORT_NAMES } from './names'
import { ProviderLogo } from './provider-logo'
import { type ModelChoice, effortFor, usable } from './store'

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

const NO_AGENT = ''
const USER_DEFAULT = 'default'

/** The composer's one chip for which agent and model run the thread, and how hard it thinks. */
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
  const chosenAgent = agents?.list.find((agent) => agent.name === agents.chosen)
  const ready = usable(providers)
  const model = ready
    .find((provider) => provider.provider === choice.provider)
    ?.models.find((each) => each.id === choice.model)
  const pick = (provider: ProviderInfo, picked: ProviderModel) =>
    onChoose({
      provider: provider.provider,
      model: picked.id,
      effort: effortFor(picked, choice.effort),
    })

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Model and effort"
        className={buttonVariants({ variant: 'ghost', size: 'pick' })}
      >
        {chosenAgent && (
          <>
            <AgentTile agent={chosenAgent} small />
            {chosenAgent.name}
          </>
        )}
        {fallback?.chosen ? (
          'Your default'
        ) : (
          <>
            {!chosenAgent && <ProviderLogo provider={choice.provider} />}
            <span className={cn(chosenAgent && 'text-muted-foreground')}>
              {model?.name ?? choice.model}
            </span>
            {choice.effort && (
              <span className="text-muted-foreground">{EFFORT_NAMES[choice.effort]}</span>
            )}
          </>
        )}
        <Icon icon={ArrowDown01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="min-w-72">
        {agents && agents.list.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Agents</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={agents.chosen ?? NO_AGENT}>
              <DropdownMenuRadioItem value={NO_AGENT} onClick={() => agents.onChoose(null)}>
                <span className="flex-1 truncate">None</span>
              </DropdownMenuRadioItem>
              {agents.list.map((agent) => (
                <DropdownMenuRadioItem
                  key={`${agent.scope}/${agent.name}`}
                  value={agent.name}
                  title={agent.description}
                  onClick={() => agents.onChoose(agent)}
                >
                  <AgentTile agent={agent} small />
                  <span className="flex-1 truncate">{agent.name}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </DropdownMenuGroup>
        )}
        <DropdownMenuRadioGroup
          value={fallback?.chosen ? USER_DEFAULT : modelKey(choice.provider, choice.model)}
        >
          {fallback && (
            <>
              <DropdownMenuRadioItem value={USER_DEFAULT} onClick={fallback.onChoose}>
                <span className="flex-1 truncate">Your default</span>
              </DropdownMenuRadioItem>
              <DropdownMenuSeparator />
            </>
          )}
          {ready.map((provider, index) => (
            <DropdownMenuGroup key={provider.provider}>
              {index > 0 && <DropdownMenuSeparator />}
              {ready.length > 1 && (
                <DropdownMenuLabel>{PROVIDER_NAMES[provider.provider]}</DropdownMenuLabel>
              )}
              {provider.models.map((each) => (
                <DropdownMenuRadioItem
                  key={each.id}
                  value={modelKey(provider.provider, each.id)}
                  onClick={() => pick(provider, each)}
                >
                  <ProviderLogo provider={provider.provider} />
                  <span className="flex-1 truncate">{each.name}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuRadioGroup>
        {!fallback?.chosen && model && model.efforts.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Effort</DropdownMenuLabel>
            <div className="m-1.5 mt-1 flex gap-0.5 rounded-[7px] bg-card p-0.5">
              {model.efforts.map((effort) => (
                <DropdownMenuItem
                  key={effort}
                  closeOnClick={false}
                  onClick={() => onChoose({ ...choice, effort })}
                  className={cn(
                    'min-h-6 flex-1 justify-center rounded-sm px-2 text-[12px] whitespace-nowrap text-muted-foreground',
                    effort === choice.effort && 'bg-selected text-foreground',
                  )}
                >
                  {EFFORT_NAMES[effort]}
                </DropdownMenuItem>
              ))}
            </div>
          </DropdownMenuGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function modelKey(provider: string, model: string): string {
  return `${provider}/${model}`
}
