import type { Task, TaskId, TaskStatus, Thread } from '@ferro/protocol'
import { ArrowLeft01Icon, BotIcon, MoreHorizontalIcon, UserIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemGroup } from '@/components/ui/item'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentTile } from '@/features/agents/agent-tile'
import { choiceFor, useRoster } from '@/features/agents/store'
import { useEscape } from '@/features/commands/escape'
import { useIsHere, usePlace } from '@/features/layout/place'
import { WORKFLOW_ORDER, WORKFLOWS } from '@/features/line/workflows'
import { ModelPicker } from '@/features/providers/model-picker'
import { useProviders } from '@/features/providers/store'
import { openThread, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import {
  blockerOptions,
  blocksOf,
  childrenOf,
  groupOf,
  GROUPS,
  handleOf,
  isEditable,
  parentOptions,
  PRIORITIES,
  progressOf,
  SETTABLE,
  type TaskFields,
} from './board'
import { blockerOf, threadStatus } from './progress'
import { approveTask, createTask, discardTask, editTask, setTaskStatus, startTask } from './store'
import { GroupIcon, Handle, PriorityIcon } from './task-marks'

interface DetailProps {
  /** The task to show, or `null` to make one. */
  task: Task | null
  project: string
  /** What a new task starts with: the agent of the thread the Board is open beside. */
  defaults: Pick<TaskFields, 'provider' | 'model' | 'effort'>
  tasks: readonly Task[]
  onClose: () => void
  onOpen: (task: TaskId) => void
}

const DELEGATES: readonly { value: Task['delegate']; label: string; icon: IconSvgElement }[] = [
  { value: 'agent', label: 'An agent', icon: BotIcon },
  { value: 'you', label: 'You', icon: UserIcon },
]

/** Marks a Done-by choice as one of the user's agents, apart from the plain ones. */
const AGENT_PREFIX = 'agent:'

const NEW_STATUSES: readonly { value: TaskStatus; label: string }[] = [
  { value: 'todo', label: 'Todo' },
  { value: 'backlog', label: 'Backlog' },
]

function fieldsOf(task: Task): TaskFields {
  const { title, description, criteria, priority, parent, blockedBy, delegate } = task
  const { workflow, provider, model, effort, agent } = task
  return {
    title,
    description,
    criteria,
    priority,
    parent,
    blockedBy,
    delegate,
    workflow,
    provider,
    model,
    effort,
    agent,
  }
}

/** A task's page on the Board: what it asks, who does it, what it waits for and where it is. */
export function TaskDetail(props: DetailProps) {
  const { task, onClose } = props
  const here = useIsHere(usePlace())
  useEscape(onClose, here)
  return task ? <ShownTask {...props} task={task} /> : <NewTask {...props} />
}

function Header({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <header className="flex h-9 flex-none items-center gap-2 px-1.5">
      <Button variant="ghost" size="icon" aria-label="Back to the tasks" onClick={onClose}>
        <Icon icon={ArrowLeft01Icon} />
      </Button>
      {children}
    </header>
  )
}

function ShownTask({ task, project, tasks, onClose, onOpen }: DetailProps & { task: Task }) {
  const thread = useThreads((state) => state.threads.find((each) => each.id === task.thread))
  const projectInfo = useThreads((state) => state.projects.find((each) => each.id === project))
  const editable = isEditable(task)
  const group = groupOf(task, thread)
  const save = (more: Partial<TaskFields>) =>
    void editTask({ task: task.id, ...fieldsOf(task), ...more })
  const name = (each: Task) => handleOf(each, projectInfo)
  const hasChildren = childrenOf(task, tasks).length > 0
  const startable =
    editable && task.delegate === 'agent' && !hasChildren && blockerOf(task, tasks) === undefined
  const statuses = SETTABLE.filter(
    ({ id }) => task.status !== 'started' || id === 'done' || id === 'canceled',
  )

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <Header onClose={onClose}>
        <Handle task={task} className="flex-1" />
        {task.status === 'triage' && (
          <Button variant="secondary" onClick={() => approveTask(task.id)}>
            Approve
          </Button>
        )}
        {startable && <Button onClick={() => startTask(task.id)}>Start now</Button>}
        {thread && (
          <Button variant="secondary" onClick={() => openThread(thread.id)}>
            Open thread
          </Button>
        )}
        {editable && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="More"
              render={<Button variant="ghost" size="icon" className="text-subtle-foreground" />}
            >
              <Icon icon={MoreHorizontalIcon} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                className="text-destructive"
                onClick={() => {
                  discardTask(task.id)
                  onClose()
                }}
              >
                Delete task
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </Header>
      <div className="@container min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-6">
        <div className="grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_240px]">
          <div className={WORDS_COLUMN}>
            <Words
              key={`${task.id}:${task.updatedAt}`}
              fields={fieldsOf(task)}
              editable={editable}
              onSave={save}
            />
            {thread && <ThreadLine thread={thread} />}
            <Related
              label={`Pieces · ${progressOf(task, tasks).done}/${progressOf(task, tasks).total}`}
              list={childrenOf(task, tasks)}
              name={name}
              onOpen={onOpen}
            />
            <Related
              label="Waits for"
              list={tasks.filter((each) => task.blockedBy.includes(each.id))}
              name={name}
              onOpen={onOpen}
            />
            <Related label="Blocks" list={blocksOf(task, tasks)} name={name} onOpen={onOpen} />
            <Related
              label="Follow-ups its agent filed"
              list={tasks.filter((each) => each.source === task.id)}
              name={name}
              onOpen={onOpen}
            />
          </div>
          <FieldGroup className="gap-0.5 self-start text-[12.5px]">
            <Property label="Status">
              <Choice
                label="Status"
                current={GROUPS.find(({ id }) => id === group)?.label ?? ''}
                icon={<GroupIcon group={group} />}
                options={statuses.map(({ id, label }) => ({ value: id, label }))}
                value={task.status}
                onPick={(status) => setTaskStatus(task.id, status)}
              />
            </Property>
            <Fields
              task={task}
              fields={fieldsOf(task)}
              tasks={tasks}
              editable={editable}
              onChange={save}
            />
            <Property label="Made by">
              <MadeByText task={task} tasks={tasks} name={name} onOpen={onOpen} />
            </Property>
          </FieldGroup>
        </div>
      </div>
    </div>
  )
}

function NewTask({ project, defaults, tasks, onClose }: DetailProps) {
  const [fields, setFields] = useState<TaskFields>({
    title: '',
    description: '',
    criteria: [],
    priority: 'none',
    parent: null,
    blockedBy: [],
    delegate: 'agent',
    workflow: 'ship',
    agent: null,
    ...defaults,
  })
  const [status, setStatus] = useState<TaskStatus>('todo')
  const change = (more: Partial<TaskFields>) => setFields((before) => ({ ...before, ...more }))
  const ready = fields.title.trim() !== ''
  const create = async () => {
    if (!ready) return
    const made = await createTask({ project, status, ...fields })
    if (made) onClose()
  }
  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <Header onClose={onClose}>
        <span className="flex-1 text-[12.5px] text-subtle-foreground">New task</span>
        {ready && <Button onClick={() => void create()}>Create task</Button>}
      </Header>
      <div className="@container min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-6">
        <div className="grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_240px]">
          <div className={WORDS_COLUMN}>
            <Words
              fields={fields}
              editable
              focusTitle
              onSave={change}
              onSubmit={() => void create()}
              live
            />
          </div>
          <FieldGroup className="gap-0.5 self-start text-[12.5px]">
            <Property label="Status">
              <Choice
                label="Status"
                current={NEW_STATUSES.find(({ value }) => value === status)?.label ?? ''}
                icon={<GroupIcon group={status === 'todo' ? 'todo' : 'backlog'} />}
                options={NEW_STATUSES}
                value={status}
                onPick={setStatus}
              />
            </Property>
            <Fields
              task={null}
              fields={fields}
              tasks={tasks}
              project={project}
              editable
              onChange={change}
            />
          </FieldGroup>
        </div>
      </div>
    </div>
  )
}

/** Capped so long lines stay readable on a wide card. */
const WORDS_COLUMN = 'flex min-w-0 max-w-3xl flex-col gap-4'

function toLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * Title, description and criteria. A shown task saves each when it loses focus; a new one,
 * `live`, as it's typed.
 */
function Words({
  fields,
  editable,
  focusTitle = false,
  live = false,
  onSave,
  onSubmit,
}: {
  fields: TaskFields
  editable: boolean
  focusTitle?: boolean
  live?: boolean
  onSave: (more: Partial<TaskFields>) => void
  /** ⌘Enter in any field, for a form that has a button to press. */
  onSubmit?: () => void
}) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (onSubmit && event.key === 'Enter' && event.metaKey) onSubmit()
  }
  const [title, setTitle] = useState(fields.title)
  const [description, setDescription] = useState(fields.description)
  const [criteria, setCriteria] = useState(fields.criteria.join('\n'))
  const criteriaId = useId()
  const saveTitle = () => {
    if (title.trim() === '') setTitle(fields.title)
    else if (title !== fields.title) onSave({ title })
  }
  const saveCriteria = () => {
    const next = toLines(criteria)
    if (next.join('\n') !== fields.criteria.join('\n')) onSave({ criteria: next })
  }

  if (!editable) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-[17px] leading-6 font-medium">{fields.title}</h1>
        {fields.description && (
          <p className="whitespace-pre-wrap text-subtle-foreground">{fields.description}</p>
        )}
        {fields.criteria.length > 0 && (
          <section>
            <h2 className="text-[12px] text-muted-foreground">Done when</h2>
            <ul className="mt-1 list-disc pl-4.5 text-subtle-foreground">
              {fields.criteria.map((criterion) => (
                <li key={criterion} className="py-0.5">
                  {criterion}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    )
  }

  const field =
    'resize-none rounded-md border-0 bg-transparent px-2 py-1.5 placeholder:text-faint hover:bg-hover focus-visible:bg-hover focus-visible:ring-0 dark:bg-transparent dark:hover:bg-hover dark:focus-visible:bg-hover'
  return (
    <FieldGroup className="gap-2">
      <Input
        aria-label="Title"
        placeholder="Task title"
        ref={(input) => {
          if (focusTitle) input?.focus()
        }}
        onKeyDown={onKeyDown}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value)
          if (live) onSave({ title: event.target.value })
        }}
        onBlur={live ? undefined : saveTitle}
        className={cn(field, '-mx-2 h-auto text-[17px] leading-6 font-medium')}
      />
      <Textarea
        aria-label="Description"
        onKeyDown={onKeyDown}
        placeholder="What the agent should do. It reads this with no other context."
        value={description}
        rows={3}
        onChange={(event) => {
          setDescription(event.target.value)
          if (live) onSave({ description: event.target.value })
        }}
        onBlur={
          live || description === fields.description ? undefined : () => onSave({ description })
        }
        className={cn(field, '-mx-2 min-h-18 text-[13px] text-subtle-foreground md:text-[13px]')}
      />
      <Field className="gap-1">
        <FieldLabel htmlFor={criteriaId} className="text-[12px] font-normal text-muted-foreground">
          Done when · one per line
        </FieldLabel>
        <Textarea
          id={criteriaId}
          placeholder="The tests for search pass"
          onKeyDown={onKeyDown}
          value={criteria}
          rows={2}
          onChange={(event) => {
            setCriteria(event.target.value)
            if (live) onSave({ criteria: toLines(event.target.value) })
          }}
          onBlur={live ? undefined : saveCriteria}
          className={cn(field, '-mx-2 min-h-12 text-[13px] text-subtle-foreground md:text-[13px]')}
        />
      </Field>
    </FieldGroup>
  )
}

function ThreadLine({ thread }: { thread: Thread }) {
  const status = threadStatus(thread)
  return (
    <Item
      // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
      render={<button type="button" />}
      onClick={() => openThread(thread.id)}
      className="-mx-2 w-auto flex-nowrap gap-2 rounded-md border-0 px-2 py-1.5 text-left text-[13px] hover:bg-hover"
    >
      <span className="text-[12px] text-muted-foreground">Thread</span>
      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      {status.text && (
        <span
          className={cn(
            'text-[12px] text-muted-foreground',
            status.column === 'needsYou' && 'text-attention',
          )}
        >
          {status.text}
        </span>
      )}
    </Item>
  )
}

function MadeByText({
  task,
  tasks,
  name,
  onOpen,
}: {
  task: Task
  tasks: readonly Task[]
  name: (task: Task) => string
  onOpen: (task: TaskId) => void
}) {
  const source = tasks.find((each) => each.id === task.source)
  return (
    <span className="px-2 text-subtle-foreground">
      {task.madeBy === 'planner' ? 'The Planner' : task.madeBy === 'agent' ? 'An agent' : 'You'}
      {source && (
        <>
          , on{' '}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="link"
                  onClick={() => onOpen(source.id)}
                  className="inline h-auto p-0 font-normal text-subtle-foreground tabular-nums underline decoration-faint underline-offset-2 hover:decoration-current"
                />
              }
            >
              {name(source)}
            </TooltipTrigger>
            <TooltipContent>{source.title}</TooltipContent>
          </Tooltip>
        </>
      )}
    </span>
  )
}

function Related({
  label,
  list,
  name,
  onOpen,
}: {
  label: string
  list: readonly Task[]
  name: (task: Task) => string
  onOpen: (task: TaskId) => void
}) {
  if (list.length === 0) return null
  return (
    <section>
      <h2 className="pb-1 text-[12px] text-muted-foreground">{label}</h2>
      <ItemGroup className="gap-0">
        {list.map((each) => (
          <li key={each.id} className="list-none">
            <Item
              // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
              render={<button type="button" />}
              onClick={() => onOpen(each.id)}
              className="-mx-2 grid w-auto grid-cols-[16px_52px_minmax(0,1fr)] flex-nowrap gap-2 rounded-md border-0 px-2 py-1.5 text-left text-[13px] hover:bg-hover"
            >
              <PriorityIcon priority={each.priority} />
              <span className="text-[12px] text-muted-foreground tabular-nums">{name(each)}</span>
              <span className={cn('truncate', each.status === 'done' && 'text-muted-foreground')}>
                {each.title}
              </span>
            </Item>
          </li>
        ))}
      </ItemGroup>
    </section>
  )
}

/** Priority, owner, how it runs, and what it hangs off and waits for. */
function Fields({
  task,
  fields,
  tasks,
  project = task?.project ?? '',
  editable,
  onChange,
}: {
  task: Task | null
  fields: TaskFields
  tasks: readonly Task[]
  project?: string
  editable: boolean
  onChange: (more: Partial<TaskFields>) => void
}) {
  const providers = useProviders((state) => state.providers)
  const projectInfo = useThreads((state) => state.projects.find((each) => each.id === project))
  const priority = PRIORITIES.find(({ id }) => id === fields.priority)
  const parent = tasks.find((each) => each.id === fields.parent)
  const parents = parentOptions(task, project, tasks)
  const blockers = blockerOptions(task, project, tasks)
  const waits = tasks.filter((each) => fields.blockedBy.includes(each.id))
  const name = (each: Task) => handleOf(each, projectInfo)
  // A parent is done when its pieces are, so nobody works on it directly.
  const isParent = task !== null && childrenOf(task, tasks).length > 0

  return (
    <>
      <Property label="Priority">
        {editable ? (
          <Choice
            label="Priority"
            current={priority?.label ?? ''}
            icon={<PriorityIcon priority={fields.priority} />}
            options={PRIORITIES.map(({ id, label }) => ({ value: id, label }))}
            value={fields.priority}
            onPick={(value) => onChange({ priority: value })}
          />
        ) : (
          <ReadOnly text={priority?.label ?? ''} />
        )}
      </Property>
      {!isParent && (
        <Property label="Done by">
          <DoneBy fields={fields} project={project} editable={editable} onChange={onChange} />
        </Property>
      )}
      {!isParent && fields.delegate === 'agent' && (
        <>
          <Property label="Workflow">
            {editable ? (
              <Choice
                label="Workflow"
                current={WORKFLOWS[fields.workflow].name}
                icon={
                  <Icon icon={WORKFLOWS[fields.workflow].icon} className="text-muted-foreground" />
                }
                options={WORKFLOW_ORDER.map((id) => ({ value: id, label: WORKFLOWS[id].name }))}
                value={fields.workflow}
                onPick={(value) => onChange({ workflow: value })}
              />
            ) : (
              <ReadOnly text={WORKFLOWS[fields.workflow].name} />
            )}
          </Property>
          {editable && providers && fields.model !== null && (
            <Property label="Runs on">
              <ModelPicker
                providers={providers}
                choice={{ provider: fields.provider, model: fields.model, effort: fields.effort }}
                onChoose={(choice) => onChange(choice)}
              />
            </Property>
          )}
        </>
      )}
      {(editable ? parents.length > 0 || parent : parent) && (
        <Property label="Part of">
          {editable ? (
            <Choice
              label="Part of"
              current={parent ? parent.title : 'Nothing'}
              options={[
                { value: '', label: 'Nothing' },
                ...parents.map((each) => ({
                  value: each.id,
                  label: `${name(each)} ${each.title}`,
                })),
              ]}
              value={fields.parent ?? ''}
              onPick={(value) => onChange({ parent: value === '' ? null : value })}
            />
          ) : (
            <ReadOnly text={parent?.title ?? ''} />
          )}
        </Property>
      )}
      {(editable ? blockers.length > 0 : waits.length > 0) && (
        <Property label="Waits for">
          {editable ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Waits for"
                render={<Button variant="ghost" size="pick" className="max-w-full" />}
              >
                <span className="truncate">
                  {waits.length > 0 ? waits.map(name).join(', ') : 'Nothing'}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="max-h-80 min-w-64">
                {blockers.map((each) => (
                  <DropdownMenuCheckboxItem
                    key={each.id}
                    closeOnClick={false}
                    checked={fields.blockedBy.includes(each.id)}
                    onCheckedChange={(checked) =>
                      onChange({
                        blockedBy: checked
                          ? [...fields.blockedBy, each.id]
                          : fields.blockedBy.filter((id) => id !== each.id),
                      })
                    }
                  >
                    <span className="w-12 text-[12px] text-muted-foreground tabular-nums">
                      {name(each)}
                    </span>
                    <span className="flex-1 truncate">{each.title}</span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <ReadOnly text={waits.map(name).join(', ')} />
          )}
        </Property>
      )}
    </>
  )
}

/** Who does a task: an agent, one of the user's agents, or the user. */
function DoneBy({
  fields,
  project,
  editable,
  onChange,
}: {
  fields: TaskFields
  project: string
  editable: boolean
  onChange: (more: Partial<TaskFields>) => void
}) {
  const roster = useRoster(project)
  const providers = useProviders((state) => state.providers)
  const agentName = fields.delegate === 'agent' ? fields.agent : null
  const found = roster.find((each) => each.name === agentName)
  const plain = DELEGATES.find(({ value }) => value === fields.delegate)
  const current = agentName ? (
    <>
      <AgentTile agent={found ?? { name: agentName, color: null }} small />
      <span className="truncate">{found ? agentName : `${agentName} (missing)`}</span>
    </>
  ) : (
    plain && (
      <>
        <Icon icon={plain.icon} className="text-muted-foreground" />
        <span className="truncate">{plain.label}</span>
      </>
    )
  )
  if (!editable) return <span className="flex items-center gap-1.5 px-2">{current}</span>
  const pickNamed = (name: string) => {
    const agent = roster.find((each) => each.name === name)
    if (!agent) return
    const own = { provider: fields.provider, model: fields.model ?? '', effort: fields.effort }
    const picked = providers ? choiceFor(agent, providers, own) : own
    // Only the agent's own setup changes the model; otherwise the task keeps its own.
    onChange({ delegate: 'agent', agent: name, ...(picked !== own && picked) })
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Who does it"
        render={<Button variant="ghost" size="pick" className="max-w-full" />}
      >
        {current}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 min-w-48">
        <DropdownMenuRadioGroup value={agentName ? `${AGENT_PREFIX}${agentName}` : fields.delegate}>
          <DropdownMenuRadioItem
            value="agent"
            onClick={() => onChange({ delegate: 'agent', agent: null })}
          >
            <Icon icon={BotIcon} className="text-muted-foreground" />
            <span className="flex-1 truncate">An agent</span>
          </DropdownMenuRadioItem>
          {roster.map((agent) => (
            <DropdownMenuRadioItem
              key={`${agent.scope}/${agent.name}`}
              value={`${AGENT_PREFIX}${agent.name}`}
              title={agent.description}
              onClick={() => pickNamed(agent.name)}
            >
              <AgentTile agent={agent} small />
              <span className="flex-1 truncate">{agent.name}</span>
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuRadioItem
            value="you"
            onClick={() => onChange({ delegate: 'you', agent: null })}
          >
            <Icon icon={UserIcon} className="text-muted-foreground" />
            <span className="flex-1 truncate">You</span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ReadOnly({ text }: { text: string }) {
  return <span className="px-2 text-subtle-foreground">{text}</span>
}

function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Field orientation="horizontal" className="min-h-8 gap-1 *:data-[slot=field-label]:flex-none!">
      <FieldLabel className="w-20 text-[length:inherit] font-normal text-muted-foreground">
        {label}
      </FieldLabel>
      <div className="min-w-0 flex-1">{children}</div>
    </Field>
  )
}

/** A property's value as a chip that opens its choices. */
function Choice<V extends string>({
  label,
  current,
  icon,
  options,
  value,
  onPick,
}: {
  label: string
  current: string
  icon?: ReactNode
  options: readonly { value: V; label: string }[]
  value: V
  onPick: (value: V) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        render={<Button variant="ghost" size="pick" className="max-w-full" />}
      >
        {icon}
        <span className="truncate">{current}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 min-w-48">
        <DropdownMenuRadioGroup value={value}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              onClick={() => onPick(option.value)}
            >
              <span className="flex-1 truncate">{option.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
