import {
  ArrowDown01Icon,
  Message01Icon,
  Target02Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuTrigger,
} from '@/components/ui/menu'

import { type Approach, chooseApproach, useLineChoice } from './store'
import { STAGE_NAMES, WORKFLOW_ORDER, WORKFLOWS } from './workflows'

const GOAL = {
  name: 'Plan a goal',
  icon: Target02Icon,
  detail: 'The Planner splits it into tasks for you to approve',
}

const BUILD_ONLY = {
  name: 'Build only',
  icon: Message01Icon,
  detail: 'The agent works; checking and shipping are yours',
}

/** The new-thread composer's chip for how far Ferro takes the work on its own. */
export function WorkflowPicker() {
  const chosen = useLineChoice((state) => state.approach)
  const current = chosen === 'goal' ? GOAL : chosen ? WORKFLOWS[chosen] : BUILD_ONLY
  const options: {
    id: Approach
    name: string
    icon: typeof current.icon
    detail: string
  }[] = [
    ...WORKFLOW_ORDER.map((id) => ({
      id,
      name: WORKFLOWS[id].name,
      icon: WORKFLOWS[id].icon,
      detail: WORKFLOWS[id].stages.map((stage) => STAGE_NAMES[stage]).join(' › '),
    })),
    { id: 'goal', ...GOAL },
    { id: null, ...BUILD_ONLY },
  ]

  return (
    <Menu>
      <MenuTrigger
        aria-label="Workflow"
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] whitespace-nowrap text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring data-popup-open:bg-hover data-popup-open:text-foreground"
      >
        <Icon icon={current.icon} />
        {current.name}
        <Icon icon={ArrowDown01Icon} />
      </MenuTrigger>
      <MenuContent side="top" className="min-w-72">
        <MenuGroup>
          <MenuLabel>Workflow</MenuLabel>
          {options.map((option) => (
            <MenuItem
              key={option.id ?? 'none'}
              onClick={() => chooseApproach(option.id)}
              className="h-auto items-start py-1.75"
            >
              <Icon icon={option.icon} className="mt-0.5" />
              <span className="flex-1">
                <span className="block">{option.name}</span>
                <span className="block text-[11.5px] leading-[1.4] text-muted-foreground">
                  {option.detail}
                </span>
              </span>
              {option.id === chosen && <Icon icon={Tick02Icon} className="mt-0.5 text-primary" />}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}
