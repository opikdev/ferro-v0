import { Cancel01Icon, WorkflowSquare06Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { type ApproachInfo, approachInfo, APPROACHES, WORKFLOW_OPTIONS } from './approaches'
import { chooseApproach, useLineChoice } from './store'

/** The radio value while nothing is chosen; no option carries it. */
const NONE = 'none'

/**
 * The new-thread composer's workflow control: an icon while the agent only builds, and the
 * chosen workflow's chip in its place once one is picked.
 */
export function WorkflowPicker() {
  const chosen = useLineChoice((state) => state.approach)
  const current = chosen === null ? null : approachInfo(chosen)

  return (
    <DropdownMenu>
      {/* One trigger in both states: swapping it while the menu closes would drop its anchor. */}
      <span
        className={cn(
          'inline-flex h-7 items-center rounded-lg',
          current && 'bg-progress-tint text-primary',
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                aria-label={current ? `Workflow: ${current.name}` : 'Workflow'}
                render={
                  <Button
                    variant="ghost"
                    size={current ? 'sm' : 'icon'}
                    className={cn(
                      current
                        ? 'px-2 pr-1 text-primary hover:bg-transparent hover:text-primary'
                        : 'text-subtle-foreground',
                    )}
                  />
                }
              />
            }
          >
            <Icon icon={current?.icon ?? WorkflowSquare06Icon} />
            {current?.name}
          </TooltipTrigger>
          <TooltipContent>
            {current ? 'Change workflow' : 'Workflow, or type / to pick one'}
          </TooltipContent>
        </Tooltip>
        {current && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${current.name}`}
                  className="mr-0.5 size-5 rounded-md text-primary/70 hover:bg-primary/15 hover:text-primary"
                  onClick={() => chooseApproach(null)}
                />
              }
            >
              <Icon icon={Cancel01Icon} />
            </TooltipTrigger>
            <TooltipContent>The agent only builds; checking and shipping are yours</TooltipContent>
          </Tooltip>
        )}
      </span>
      <DropdownMenuContent side="top" align="start" className="min-w-72">
        <DropdownMenuRadioGroup value={chosen ?? NONE}>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workflows</DropdownMenuLabel>
            {WORKFLOW_OPTIONS.map((option) => (
              <Option key={option.id} option={option} />
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Other</DropdownMenuLabel>
            {APPROACHES.filter((option) => option.id === 'goal').map((option) => (
              <Option key={option.id} option={option} />
            ))}
          </DropdownMenuGroup>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Option({ option }: { option: ApproachInfo }) {
  return (
    <DropdownMenuRadioItem
      value={option.id}
      onClick={() => chooseApproach(option.id)}
      className="items-start"
    >
      <Icon icon={option.icon} className="mt-2" />
      <span className="flex min-w-0 flex-1 flex-col py-1.75">
        <span className="text-foreground">{option.name}</span>
        <span className="text-[11.5px] leading-[1.4] text-muted-foreground">{option.detail}</span>
      </span>
    </DropdownMenuRadioItem>
  )
}
