import type { Attachment, Issue, SendMode } from '@ferro/protocol'
import { ArrowDown01Icon, FolderAddIcon, GitBranchIcon } from '@hugeicons/core-free-icons'
import { useMemo, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ModelPicker } from '@/features/agents/model-picker'
import { choiceFor, useRoster } from '@/features/agents/named'
import { choose, resolve, useAgents } from '@/features/agents/store'
import { useEscape } from '@/features/commands/escape'
import { useFetched } from '@/features/daemon/use-fetched'
import { useIsHere, usePlace } from '@/features/layout/place'
import { useLineChoice } from '@/features/line/store'
import { WorkflowPicker } from '@/features/line/workflow-picker'
import { SetupChecklist } from '@/features/setup/setup-checklist'
import { IssueList, issuePrompt } from '@/features/tasks/issue-list'

import { BAR_CHIP } from './bar-chip'
import { BranchPicker } from './branch-picker'
import { commandSuggest, useCommands } from './command-suggest'
import { Composer } from './composer'
import { type DraftKey, draftOf, rememberFirstPrompt, setDraft, useDrafts } from './drafts'
import { fileSuggest } from './file-suggest'
import { ProjectTile } from './project-tile'
import { addProject, chooseComposeProject, closeNewThread, createThread, useThreads } from './store'
import { FolderChip, useWorkIn, WorkInPicker } from './work-in-picker'

const DEFAULT_AGENT = { runtime: 'claude', model: null, effort: null } as const
const NEW_DRAFT: DraftKey = 'new'

/** Asks before an issue replaces what you'd already typed. */
function IssueOffer({
  issue,
  onReplace,
  onKeep,
}: {
  issue: Issue
  onReplace: () => void
  onKeep: () => void
}) {
  return (
    <div className="mb-2 flex items-center gap-2 rounded-lg bg-hover py-1 pr-1 pl-2.5 text-[12.5px]">
      <span className="min-w-0 flex-1 truncate text-subtle-foreground">
        Replace your text with issue #{issue.number}?
      </span>
      <Button size="pick" variant="ghost" onClick={onKeep}>
        Keep mine
      </Button>
      <Button size="pick" variant="secondary" onClick={onReplace}>
        Replace
      </Button>
    </div>
  )
}

/** Adds a project and starts the new thread in it. */
async function add() {
  const added = await addProject()
  if (added) chooseComposeProject(added.id)
  return added
}

/** Starts a thread: what to do, and in which project. */
export function NewThread() {
  const projects = useThreads((state) => state.projects)
  const lastUsed = useThreads(
    (state) => state.threads.toSorted((a, b) => b.createdAt - a.createdAt).at(0)?.project,
  )
  const agents = useAgents((state) => state.agents)
  const storedChoice = useAgents((state) => state.choice)
  const agentChoice = agents ? resolve(agents, storedChoice) : storedChoice
  const approach = useLineChoice((state) => state.approach)
  const chosen = useThreads((state) => state.composeProject)
  // An issue picked over text you'd typed waits for you to say which to keep.
  const [offered, setOffered] = useState<Issue | null>(null)
  const firstPrompts = useDrafts((state) => state.firstPrompts)
  const pick = (issue: Issue) => {
    if (draftOf(NEW_DRAFT).trim() === '') setDraft(NEW_DRAFT, issuePrompt(issue))
    else setOffered(issue)
  }
  // A branch picked in one project means nothing in the next.
  const [picked, setPicked] = useState<{ project: string; branch: string } | null>(null)
  const project =
    projects.find((each) => each.id === chosen) ??
    projects.find((each) => each.id === lastUsed) ??
    projects.at(0)

  const from = project && picked?.project === project.id ? picked.branch : null
  const roster = useRoster(project?.id)
  const [namedPick, setNamedPick] = useState<string | null>(null)
  // A goal is split by the Planner, which no named agent replaces.
  const named =
    approach === 'goal' ? null : (roster.find((each) => each.name === namedPick) ?? null)
  const { workIn } = useWorkIn(project)
  const files = useFetched(
    project?.id ?? null,
    () => window.ferro.request('project.files', { project: project?.id ?? '' }),
    0,
  )
  const listed = files.state === 'ready' ? files.value : null
  const commands = useCommands(
    project?.id ?? null,
    (agentChoice ?? DEFAULT_AGENT).runtime,
    NEW_DRAFT,
  )
  const suggest = useMemo(
    () => fileSuggest(listed ?? [], commandSuggest(commands)),
    [listed, commands],
  )
  // Outside git a thread can only work in the folder, so there's nothing to choose.
  const plain = project?.defaultBranch === null
  const effective = plain ? null : approach

  useEscape(closeNewThread, useIsHere(usePlace()))

  const start = async (prompt: string, _mode: SendMode, attachments: readonly Attachment[]) => {
    const target = project ?? (await add())
    if (!target) return false
    // Before the agents are listed, the agent's own defaults stand in.
    const here = target.id === project?.id
    rememberFirstPrompt(prompt)
    const inFolder = target.defaultBranch === null
    const how = inFolder ? null : approach
    return createThread(
      target.id,
      prompt,
      {
        ...(agentChoice ?? DEFAULT_AGENT),
        kind: how === 'goal' ? 'goal' : 'task',
        workflow: how === 'goal' ? null : how,
        workIn: inFolder ? 'checkout' : here ? workIn : 'worktree',
        from: here && !inFolder ? from : null,
        agent: here ? (named?.name ?? null) : null,
      },
      attachments,
    )
  }

  return (
    <section
      aria-label="New thread"
      className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4.5 overflow-auto p-6"
    >
      <h2 className="text-[20px] font-medium tracking-[-0.02em]">What should we work on?</h2>
      <SetupChecklist onAddProject={() => void add()} />
      <div className="w-[min(680px,100%)]">
        <Composer
          draft={NEW_DRAFT}
          suggest={suggest}
          history={firstPrompts}
          attachments={
            offered && (
              <IssueOffer
                issue={offered}
                onReplace={() => {
                  setDraft(NEW_DRAFT, issuePrompt(offered))
                  setOffered(null)
                }}
                onKeep={() => setOffered(null)}
              />
            )
          }
          placeholder={effective === 'goal' ? 'Describe the goal…' : 'Describe the work…'}
          onSend={start}
          focusOnShow
          controls={
            <>
              {!plain && <WorkflowPicker />}
              {agents && agentChoice && (
                <ModelPicker
                  agents={agents}
                  choice={agentChoice}
                  onChoose={choose}
                  {...(approach !== 'goal' && {
                    named: {
                      agents: roster,
                      chosen: named?.name ?? null,
                      onChoose: (agent) => {
                        setNamedPick(agent?.name ?? null)
                        if (agent) choose(choiceFor(agent, agents, agentChoice))
                      },
                    },
                  })}
                />
              )}
            </>
          }
        >
          {/* The line bar's look, hung under the composer instead of over it. */}
          <div className="mx-2.5 flex h-9 items-center gap-0.5 rounded-b-xl bg-raised px-1.5 text-[12.5px] text-muted-foreground">
            <DropdownMenu>
              <DropdownMenuTrigger className={BAR_CHIP}>
                {project ? (
                  <>
                    <ProjectTile project={project} small />
                    {project.name}
                  </>
                ) : (
                  'Choose a project'
                )}
                <Icon icon={ArrowDown01Icon} />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {projects.map((each) => (
                  <DropdownMenuItem key={each.id} onClick={() => chooseComposeProject(each.id)}>
                    <ProjectTile project={each} small />
                    <span className="flex-1 truncate">{each.name}</span>
                  </DropdownMenuItem>
                ))}
                {projects.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem onClick={() => void add()}>
                  <Icon icon={FolderAddIcon} size="md" />
                  Add a project…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {project && plain && <FolderChip project={project} />}
            {project &&
              !plain &&
              (approach === 'goal' ? (
                // The Planner reads the project's own checkout, so there's nothing to pick.
                <span className="inline-flex h-6.5 items-center gap-1.5 px-1.5 whitespace-nowrap">
                  <Icon icon={GitBranchIcon} />
                  Plans from {project.defaultBranch}
                </span>
              ) : (
                <>
                  <WorkInPicker project={project} />
                  <BranchPicker
                    project={project}
                    workIn={workIn}
                    branch={from}
                    onPick={(branch) => setPicked({ project: project.id, branch })}
                  />
                </>
              ))}
          </div>
        </Composer>
      </div>
      {project && <IssueList project={project} onPick={pick} />}
    </section>
  )
}
