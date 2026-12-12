import type { Agent, Project, SaveAgent } from '@ferro/protocol'
import { Add01Icon, ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { useId, useState } from 'react'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { AgentTile } from '@/features/agents/agent-tile'
import {
  AGENT_COLOR_NAMES,
  AGENT_COLORS,
  deleteAgent,
  saveAgent,
  useAgents,
} from '@/features/agents/store'
import { ModelPicker } from '@/features/providers/model-picker'
import { resolve, useProviders } from '@/features/providers/store'
import { ownProjects } from '@/features/threads/compose-project'
import { ProjectTile } from '@/features/threads/project-tile'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { Page, Row, Section, Waiting } from './parts'

/** What the editor holds: a new agent's fields, or an existing one's with the name it had. */
type Draft = SaveAgent

const BLANK: Draft = {
  previous: null,
  name: '',
  description: '',
  instructions: '',
  provider: null,
  model: null,
  effort: null,
  color: 'sky',
  scope: 'personal',
  project: null,
}

/** Starting points that fill the form; nothing is kept until it's saved. */
const STARTERS: readonly Draft[] = [
  {
    ...BLANK,
    name: 'Copywriter',
    description: 'Product and UI copy: plain words, sentence case, no hype.',
    instructions:
      'Write for the reader’s goal in plain words, sentence case.\nButtons are specific verbs. Errors say what happened and how to fix it.\nBefore you finish, list every string you changed with its file and line.',
    color: 'amber',
  },
  {
    ...BLANK,
    name: 'Test writer',
    description: 'Tests that pin behaviour: edge cases first, no snapshots.',
    instructions:
      'Write tests before touching the code. Cover empty, boundary and error cases.\nEach test checks one behaviour by its outcome; never assert on internals.\nBreak the code once to prove each new test catches it.',
    color: 'teal',
  },
  {
    ...BLANK,
    name: 'Docs writer',
    description: 'Guides and READMEs that stay true to the code.',
    instructions:
      'Write what the code can’t say: purpose, setup, decisions, gotchas.\nUse second person and imperative steps. Run every command you document.\nWhen code changes, fix any doc it makes wrong in the same change.',
    color: 'violet',
  },
]

function draftOf(agent: Agent): Draft {
  const { name, description, instructions, provider, model, effort, color, scope, project } = agent
  return {
    previous: name,
    name,
    description,
    instructions,
    provider,
    model,
    effort,
    color,
    scope,
    project,
  }
}

/** The user's agents: saved setups that tasks and threads can be handed to. */
export function AgentsPage() {
  const agents = useAgents((state) => state.agents)
  const projects = ownProjects(useThreads((state) => state.projects))
  const [draft, setDraft] = useState<Draft | null>(null)

  return (
    <Page
      title="Agents"
      lead="Agents you set up once: a name, when to use them, their instructions and what runs them. Tasks and new threads can go to one, and the Planner suggests them."
    >
      {agents === null ? (
        <Waiting />
      ) : (
        <Section title={agents.length === 0 ? 'None yet' : 'Yours and your projects’'}>
          {agents.length === 0 ? (
            <Row id="agents" title="Start from one of these" detail="Or from a blank one.">
              <div className="flex flex-wrap justify-end gap-1">
                {STARTERS.map((starter) => (
                  <Button key={starter.name} variant="secondary" onClick={() => setDraft(starter)}>
                    {starter.name}
                  </Button>
                ))}
                <Button variant="ghost" onClick={() => setDraft(BLANK)}>
                  Blank
                </Button>
              </div>
            </Row>
          ) : (
            <>
              {agents.map((agent) => (
                <button
                  key={`${agent.scope}/${agent.project ?? ''}/${agent.name}`}
                  type="button"
                  aria-label={`Edit ${agent.name}`}
                  onClick={() => setDraft(draftOf(agent))}
                  className="text-left outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <Row
                    title={
                      <span className="flex items-center gap-2">
                        <AgentTile agent={agent} />
                        {agent.name}
                      </span>
                    }
                    detail={agent.description || 'No note on when to use it'}
                  >
                    {!agent.usable && (
                      <Badge
                        tone="attention"
                        title="Trust the project's setup in Projects to use it"
                      >
                        Not trusted
                      </Badge>
                    )}
                    <Badge>{whereOf(agent, projects)}</Badge>
                  </Row>
                </button>
              ))}
              <Row
                id="agents"
                title={
                  <Button variant="ghost" onClick={() => setDraft(BLANK)} className="-ml-2">
                    <Icon icon={Add01Icon} />
                    New agent
                  </Button>
                }
              />
            </>
          )}
        </Section>
      )}
      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        {draft && <Editor initial={draft} projects={projects} onDone={() => setDraft(null)} />}
      </Dialog>
    </Page>
  )
}

function whereOf(agent: Pick<Agent, 'scope' | 'project'>, projects: readonly Project[]) {
  if (agent.scope === 'personal') return 'Yours'
  return projects.find((each) => each.id === agent.project)?.name ?? 'A project'
}

const LABEL = 'text-[12px] text-muted-foreground'

function Editor({
  initial,
  projects,
  onDone,
}: {
  initial: Draft
  projects: readonly Project[]
  onDone: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [deleting, setDeleting] = useState(false)
  const id = useId()
  const providers = useProviders((state) => state.providers)
  const change = (more: Partial<Draft>) => setDraft((before) => ({ ...before, ...more }))
  const editing = initial.previous !== null
  const fallback = providers ? resolve(providers, null) : null
  const save = async () => {
    if (await saveAgent(draft)) onDone()
  }
  const remove = async () => {
    await deleteAgent({ scope: draft.scope, project: draft.project, name: initial.name })
    onDone()
  }

  return (
    <DialogContent
      showCloseButton={false}
      className="top-1/2 left-1/2 flex max-h-[85vh] w-[min(560px,92vw)] -translate-1/2 flex-col gap-3.5 overflow-auto p-5"
    >
      <DialogTitle>{editing ? `Edit ${initial.name}` : 'New agent'}</DialogTitle>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-name`} className={LABEL}>
          Name
        </label>
        <Input
          id={`${id}-name`}
          value={draft.name}
          maxLength={40}
          placeholder="Copywriter"
          onChange={(event) => change({ name: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-use`} className={LABEL}>
          When to use it
        </label>
        <Input
          id={`${id}-use`}
          value={draft.description}
          maxLength={200}
          placeholder="Product and UI copy, plain words"
          onChange={(event) => change({ description: event.target.value })}
        />
        <span className="text-[11.5px] text-faint">
          Shown in menus, and how the Planner knows when to suggest it.
        </span>
      </div>
      <label className="flex flex-col gap-1">
        <span className={LABEL}>Instructions</span>
        <textarea
          value={draft.instructions}
          rows={9}
          placeholder="What it should always do, and what to check before it finishes."
          onChange={(event) => change({ instructions: event.target.value })}
          className="min-h-32 resize-y rounded-md border border-input bg-transparent px-2.5 py-2 leading-5 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
        />
        <span className="text-[11.5px] text-faint">
          Added to what its agent is told, from its next session.
        </span>
      </label>
      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <span className={LABEL}>Runs on</span>
        <div>
          {providers && fallback && (
            <ModelPicker
              providers={providers}
              choice={
                draft.provider && draft.model
                  ? { provider: draft.provider, model: draft.model, effort: draft.effort }
                  : fallback
              }
              onChoose={(choice) => change(choice)}
              fallback={{
                chosen: draft.provider === null,
                onChoose: () => change({ provider: null, model: null, effort: null }),
              }}
            />
          )}
        </div>
        <span className={LABEL}>Colour</span>
        <RadioGroup
          aria-label="Colour"
          value={draft.color ?? 'sky'}
          onValueChange={(color) => change({ color: String(color) })}
          className="flex w-fit gap-1.5"
        >
          {AGENT_COLOR_NAMES.map((color) => (
            <RadioGroupItem
              key={color}
              value={color}
              aria-label={color}
              style={{ background: AGENT_COLORS[color] }}
              className="size-5 border-0 data-checked:border-0 data-checked:ring-2 data-checked:ring-foreground/70 data-checked:ring-offset-2 data-checked:ring-offset-raised"
            />
          ))}
        </RadioGroup>
        <span className={LABEL}>For</span>
        {editing ? (
          <span className="px-0.5 text-subtle-foreground">{whereOf(draft, projects)}</span>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="For"
              className={cn(buttonVariants({ variant: 'ghost', size: 'pick' }), 'w-fit')}
            >
              {draft.scope === 'personal' ? 'Every project (yours)' : whereOf(draft, projects)}
              <Icon icon={ArrowDown01Icon} />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-56">
              <DropdownMenuRadioGroup value={draft.project ?? ''}>
                <DropdownMenuRadioItem
                  value=""
                  onClick={() => change({ scope: 'personal', project: null })}
                >
                  Every project (yours)
                </DropdownMenuRadioItem>
                {projects.map((project) => (
                  <DropdownMenuRadioItem
                    key={project.id}
                    value={project.id}
                    onClick={() => change({ scope: 'project', project: project.id })}
                  >
                    <ProjectTile project={project} small />
                    <span className="flex-1 truncate">{project.name}</span>
                    <span className="text-[11.5px] text-muted-foreground">shared in its repo</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <footer className="mt-1 flex items-center gap-2">
        {editing &&
          (deleting ? (
            <>
              <span className="text-[12.5px] text-subtle-foreground">
                Delete its file for good?
              </span>
              <Button variant="ghost" onClick={() => setDeleting(false)}>
                Keep it
              </Button>
              <Button variant="destructive" onClick={() => void remove()}>
                Delete agent
              </Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          ))}
        <span className="flex-1" />
        {!deleting && (
          <>
            <Button variant="ghost" onClick={onDone}>
              Cancel
            </Button>
            {draft.name.trim() !== '' && (
              <Button onClick={() => void save()}>{editing ? 'Save changes' : 'Save agent'}</Button>
            )}
          </>
        )}
      </footer>
    </DialogContent>
  )
}
