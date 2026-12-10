import type { Agent, AgentModel } from '@ferro/protocol'
import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from '@/components/ui/menu'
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
    <Menu>
      <MenuTrigger
        aria-label="Model and effort"
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] whitespace-nowrap text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring data-popup-open:bg-hover data-popup-open:text-foreground"
      >
        <RuntimeLogo runtime={choice.runtime} />
        {model?.name ?? choice.model}
        {choice.effort && (
          <span className="text-muted-foreground">{EFFORT_NAMES[choice.effort]}</span>
        )}
        <Icon icon={ArrowDown01Icon} />
      </MenuTrigger>
      <MenuContent side="top" className="max-h-(--available-height) min-w-72 overflow-y-auto">
        {ready.map((agent, index) => (
          <MenuGroup key={agent.runtime}>
            {index > 0 && <MenuSeparator />}
            <MenuLabel>{AGENT_NAMES[agent.runtime]}</MenuLabel>
            {agent.models.map((each) => {
              const chosen = agent.runtime === choice.runtime && each.id === choice.model
              return (
                <MenuItem key={each.id} onClick={() => pick(agent, each)}>
                  <RuntimeLogo runtime={agent.runtime} />
                  <span className="flex-1 truncate">{each.name}</span>
                  {chosen && <Icon icon={Tick02Icon} className="text-primary" />}
                </MenuItem>
              )
            })}
          </MenuGroup>
        ))}
        {model && model.efforts.length > 0 && (
          <MenuGroup>
            <MenuSeparator />
            <MenuLabel>Effort</MenuLabel>
            <div className="m-1.5 mt-1 flex gap-0.5 rounded-[7px] bg-card p-0.5">
              {model.efforts.map((effort) => (
                <MenuItem
                  key={effort}
                  closeOnClick={false}
                  onClick={() => onChoose({ ...choice, effort })}
                  className={cn(
                    'h-6 flex-1 justify-center rounded-[5px] px-2 text-[12px] whitespace-nowrap text-muted-foreground',
                    effort === choice.effort && 'bg-selected text-foreground',
                  )}
                >
                  {EFFORT_NAMES[effort]}
                </MenuItem>
              ))}
            </div>
          </MenuGroup>
        )}
      </MenuContent>
    </Menu>
  )
}
