import type { Agent, AgentModel } from '@ferro/protocol'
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

import { AGENT_NAMES, EFFORT_NAMES } from './names'
import { RuntimeLogo } from './runtime-logo'
import { type AgentChoice, effortFor, usable } from './store'

/** The composer's one chip for which agent and model run the thread, and how hard it thinks. */
export function ModelPicker({
  agents,
  choice,
  onChoose,
}: {
  agents: readonly Agent[]
  choice: AgentChoice
  onChoose: (choice: AgentChoice) => void
}) {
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
        <RuntimeLogo runtime={choice.runtime} />
        {model?.name ?? choice.model}
        {choice.effort && (
          <span className="text-muted-foreground">{EFFORT_NAMES[choice.effort]}</span>
        )}
        <Icon icon={ArrowDown01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="min-w-72">
        <DropdownMenuRadioGroup value={modelKey(choice.runtime, choice.model)}>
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
        {model && model.efforts.length > 0 && (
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
