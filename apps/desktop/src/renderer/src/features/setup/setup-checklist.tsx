import { CheckmarkCircle02Icon, CircleIcon, Loading03Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { AGENT_NAMES } from '@/features/agents/names'
import { useAgents } from '@/features/agents/store'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

type Step = 'done' | 'todo' | 'checking'

const STEP_ICONS: Record<Step, IconSvgElement> = {
  done: CheckmarkCircle02Icon,
  todo: CircleIcon,
  checking: Loading03Icon,
}

/** What Ferro needs before the first thread; gone once it has both. */
export function SetupChecklist({ onAddProject }: { onAddProject: () => void }) {
  const agents = useAgents((state) => state.agents)
  const hasProject = useThreads((state) => state.projects.length > 0)
  const ready = agents?.filter((agent) => agent.problem === null) ?? []
  const agentStep: Step = agents === null ? 'checking' : ready.length > 0 ? 'done' : 'todo'

  if (agentStep === 'done' && hasProject) return null
  return (
    <ol
      aria-label="Setup"
      className="flex w-[min(680px,100%)] flex-col gap-px overflow-hidden rounded-lg"
    >
      <Item
        step={agentStep}
        title="An agent to run"
        detail={
          agentStep === 'checking'
            ? 'Looking for Claude Code, Codex and Antigravity…'
            : agentStep === 'done'
              ? `${ready.map((agent) => AGENT_NAMES[agent.runtime]).join(', ')} ready`
              : 'Install Claude Code, Codex or Antigravity and sign in, then open Ferro again.'
        }
      >
        {agentStep === 'todo' && (
          <ul className="mt-1 text-[12px] text-muted-foreground">
            {agents?.map((agent) => (
              <li key={agent.runtime}>
                {AGENT_NAMES[agent.runtime]}: {agent.problem}
              </li>
            ))}
          </ul>
        )}
      </Item>
      <Item
        step={hasProject ? 'done' : 'todo'}
        title="A project"
        detail="A git repository. Agents work in worktrees of it and never touch your checkout."
        action={
          !hasProject && (
            <Button size="sm" onClick={onAddProject}>
              Add project
            </Button>
          )
        }
      />
    </ol>
  )
}

function Item({
  step,
  title,
  detail,
  action,
  children,
}: {
  step: Step
  title: string
  detail: string
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <li className="flex items-start gap-3 bg-raised px-3.5 py-3">
      <Icon
        icon={STEP_ICONS[step]}
        size="md"
        className={cn(
          'mt-0.5',
          step === 'done' ? 'text-progress' : 'text-muted-foreground',
          step === 'checking' && 'animate-spin',
        )}
      />
      <div className="min-w-0 flex-1">
        <div className={cn(step === 'done' && 'text-subtle-foreground')}>{title}</div>
        <div className="text-[12px] text-muted-foreground">{detail}</div>
        {children}
      </div>
      {action}
    </li>
  )
}
