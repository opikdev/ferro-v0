import { ArrowDown01Icon, Message01Icon, Target02Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItemText,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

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

/** The radio value for building only, which has no workflow id. */
const NONE = 'none'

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
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Workflow"
        className={buttonVariants({ variant: 'ghost', size: 'pick' })}
      >
        <Icon icon={current.icon} />
        {current.name}
        <Icon icon={ArrowDown01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="min-w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workflow</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={chosen ?? NONE}>
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.id ?? NONE}
                value={option.id ?? NONE}
                onClick={() => chooseApproach(option.id)}
                className="items-start"
              >
                <Icon icon={option.icon} className="mt-2" />
                <DropdownMenuItemText title={option.name} description={option.detail} />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
