import type { Agent, AgentModel, NamedAgent } from '@ferro/protocol'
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
import { cn } from '@/lib/utils'

import { AgentTile } from './agent-tile'
import { AGENT_NAMES, EFFORT_NAMES } from './names'
import { RuntimeLogo } from './runtime-logo'
import { type AgentChoice, effortFor, usable } from './store'

/** The user's named agents to pick from first; picking one fills the model from its setup. */
interface NamedChoice {
  agents: readonly NamedAgent[]
  chosen: string | null
  onChoose: (agent: NamedAgent | null) => void
}

/** A "Your default" choice, for a setup that leaves the model to the user's default. */
interface DefaultChoice {
  chosen: boolean
  onChoose: () => void
}

const NO_NAMED_AGENT = ''
const USER_DEFAULT = 'default'

/** The composer's one chip for which agent and model run the thread, and how hard it thinks. */
export function ModelPicker({
  agents,
  choice,
  onChoose,
  named,
  fallback,
}: {
  agents: readonly Agent[]
  choice: AgentChoice
  onChoose: (choice: AgentChoice) => void
  named?: NamedChoice
  fallback?: DefaultChoice
}) {
  const namedAgent = named?.agents.find((agent) => agent.name === named.chosen)
  const ready = usable(agents)
  const model = ready
    .find((agent) => agent.runtime === choice.runtime)
    ?.models.find((each) => each.id === choice.model)
  const pick = (agent: Agent, picked: AgentModel) =>
    onChoose({
      runtime: agent.runtime,
      model: picked.id,
      effort: effortFor(picked, choice.effort),
    })

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Model and effort"
        className={buttonVariants({ variant: 'ghost', size: 'pick' })}
      >
        {namedAgent && (
          <>
            <AgentTile agent={namedAgent} small />
            {namedAgent.name}
          </>
        )}
        {fallback?.chosen ? (
          'Your default'
        ) : (
          <>
            {!namedAgent && <RuntimeLogo runtime={choice.runtime} />}
            <span className={cn(namedAgent && 'text-muted-foreground')}>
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
        {named && named.agents.length > 0 && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Named agents</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={named.chosen ?? NO_NAMED_AGENT}>
              <DropdownMenuRadioItem value={NO_NAMED_AGENT} onClick={() => named.onChoose(null)}>
                <span className="flex-1 truncate">None</span>
              </DropdownMenuRadioItem>
              {named.agents.map((agent) => (
                <DropdownMenuRadioItem
                  key={`${agent.scope}/${agent.name}`}
                  value={agent.name}
                  title={agent.description}
                  onClick={() => named.onChoose(agent)}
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
          value={fallback?.chosen ? USER_DEFAULT : modelKey(choice.runtime, choice.model)}
        >
          {fallback && (
            <>
              <DropdownMenuRadioItem value={USER_DEFAULT} onClick={fallback.onChoose}>
                <span className="flex-1 truncate">Your default</span>
              </DropdownMenuRadioItem>
              <DropdownMenuSeparator />
            </>
          )}
          {ready.map((agent, index) => (
            <DropdownMenuGroup key={agent.runtime}>
              {index > 0 && <DropdownMenuSeparator />}
              {ready.length > 1 && (
                <DropdownMenuLabel>{AGENT_NAMES[agent.runtime]}</DropdownMenuLabel>
              )}
              {agent.models.map((each) => (
                <DropdownMenuRadioItem
                  key={each.id}
                  value={modelKey(agent.runtime, each.id)}
                  onClick={() => pick(agent, each)}
                >
                  <RuntimeLogo runtime={agent.runtime} />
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

function modelKey(runtime: string, model: string): string {
  return `${runtime}/${model}`
}
