import type { Attachment, SendMode } from '@ferro/protocol'
import { GitBranchIcon } from '@hugeicons/core-free-icons'
import { useMemo, useState } from 'react'

import { Icon } from '@/components/icon'
import { choiceFor, useRoster } from '@/features/agents/store'
import { useEscape } from '@/features/commands/escape'
import { useFetched } from '@/features/daemon/use-fetched'
import { useIsHere, usePlace } from '@/features/layout/place'
import { useLineChoice } from '@/features/line/store'
import { WorkflowPicker } from '@/features/line/workflow-picker'
import { workflowSuggest } from '@/features/line/workflow-suggest'
import { ProjectPicker } from '@/features/projects/project-picker'
import { ModelPicker } from '@/features/providers/model-picker'
import { choose, resolve, useProviders } from '@/features/providers/store'
import { GitHubOffer } from '@/features/setup/github-offer'
import { blockerOf, useSetup } from '@/features/setup/readiness'
import { SetupScreen } from '@/features/setup/setup-screen'
import { useSteps } from '@/features/setup/steps'

import { BranchChip } from './branch-chip'
import type { BranchPick } from './branch-sections'
import { commandSuggest, useCommands } from './command-suggest'
import { Composer } from './composer'
import { type DraftKey, rememberFirstPrompt, useDrafts } from './drafts'
import { fileSuggest } from './file-suggest'
import { chooseComposeAgent, closeNewThread, createThread, useThreads } from './store'
import { FolderChip, useWorkIn } from './work-in-picker'

const DEFAULT_AGENT = { provider: 'claude', model: null, effort: null } as const
const NEW_DRAFT: DraftKey = 'new'

/** Starts a thread: what to do, and in which project. */
export function NewThread() {
  const projects = useThreads((state) => state.projects)
  const lastUsed = useThreads(
    (state) => state.threads.toSorted((a, b) => b.createdAt - a.createdAt).at(0)?.project,
  )
  const providers = useProviders((state) => state.providers)
  const storedChoice = useProviders((state) => state.choice)
  const modelChoice = providers ? resolve(providers, storedChoice) : storedChoice
  const approach = useLineChoice((state) => state.approach)
  const chosen = useThreads((state) => state.composeProject)
  const firstPrompts = useDrafts((state) => state.firstPrompts)
  // A branch picked in one project means nothing in the next, and each thread starts from the
  // default again.
  const [picked, setPicked] = useState<{ project: string; pick: BranchPick } | null>(null)
  const project =
    projects.find((each) => each.id === chosen) ??
    projects.find((each) => each.id === lastUsed) ??
    projects.at(0)
  const readiness = useSetup((state) => state.readiness)
  const [step = null] = useSteps() ?? []
  // Once setup shows, it stays until the user moves on from it.
  const [settingUp, setSettingUp] = useState(false)
  if (step !== null && !settingUp) setSettingUp(true)
  const blocked = project?.missing
    ? "Locate the project's folder first"
    : blockerOf(readiness, project !== undefined)

  const branch: BranchPick =
    project && picked?.project === project.id ? picked.pick : { from: null, name: null }
  const roster = useRoster(project?.id)
  const agentPick = useThreads((state) => state.composeAgent)
  // A goal is split by the Planner, which no agent replaces.
  const agent =
    approach === 'goal' ? null : (roster.find((each) => each.name === agentPick) ?? null)
  const { workIn } = useWorkIn(project)
  const files = useFetched(
    project?.id ?? null,
    () => window.ferro.request('project.files', { project: project?.id ?? '' }),
    0,
  )
  const listed = files.state === 'ready' ? files.value : null
  const commands = useCommands(
    project?.id ?? null,
    (modelChoice ?? DEFAULT_AGENT).provider,
    NEW_DRAFT,
  )
  // Outside git a thread can only work in the folder, so there's nothing to choose.
  const plain = project?.defaultBranch === null
  const suggest = useMemo(() => {
    const slash = commandSuggest(commands)
    return fileSuggest(listed ?? [], plain ? slash : workflowSuggest(slash))
  }, [listed, commands, plain])
  const effective = plain ? null : approach

  useEscape(closeNewThread, useIsHere(usePlace()))

  const start = async (prompt: string, _mode: SendMode, attachments: readonly Attachment[]) => {
    if (!project || blocked !== null) return false
    rememberFirstPrompt(prompt)
    const inFolder = project.defaultBranch === null
    const how = inFolder ? null : approach
    // Before the providers are listed, the default provider's defaults stand in.
    const started = await createThread(
      project.id,
      prompt,
      {
        ...(modelChoice ?? DEFAULT_AGENT),
        kind: how === 'goal' ? 'goal' : 'task',
        workflow: how === 'goal' ? null : how,
        workIn: inFolder ? 'checkout' : workIn,
        from: inFolder ? null : branch.from,
        branchName: inFolder || workIn === 'checkout' ? null : branch.name,
        agent: agent?.name ?? null,
      },
      attachments,
    )
    if (started) setPicked(null)
    return started
  }

  if (settingUp) {
    return (
      <section
        aria-label="Setup"
        className="flex min-w-0 flex-1 flex-col items-center justify-center-safe overflow-auto p-6"
      >
        <SetupScreen
          step={step}
          project={project?.id ?? null}
          onContinue={() => setSettingUp(false)}
        />
      </section>
    )
  }

  return (
    <section
      aria-label="New thread"
      className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4.5 overflow-auto p-6"
    >
      <h2 className="text-[20px] font-medium tracking-[-0.02em]">What should we work on?</h2>
      <GitHubOffer project={project?.id ?? null} />
      <div className="w-[min(680px,100%)]">
        <Composer
          draft={NEW_DRAFT}
          suggest={suggest}
          history={firstPrompts}
          placeholder={
            effective === 'goal'
              ? 'Describe the goal…'
              : plain
                ? 'Describe the work… @ for files, / for commands'
                : 'Describe the work… @ for files, / for workflows and commands'
          }
          blocked={blocked}
          onSend={start}
          focusOnShow
          controls={
            blocked === null && (
              <>
                {!plain && <WorkflowPicker />}
                {providers && modelChoice && (
                  <ModelPicker
                    providers={providers}
                    choice={modelChoice}
                    onChoose={choose}
                    {...(approach !== 'goal' && {
                      agents: {
                        list: roster,
                        chosen: agent?.name ?? null,
                        onChoose: (rosterAgent) => {
                          chooseComposeAgent(rosterAgent?.name ?? null)
                          if (rosterAgent) choose(choiceFor(rosterAgent, providers, modelChoice))
                        },
                      },
                    })}
                  />
                )}
              </>
            )
          }
        >
          <div className="mt-1.5 flex h-8 items-center gap-0.5 px-2 text-[12.5px] text-muted-foreground">
            <ProjectPicker project={project} />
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
                <BranchChip
                  project={project}
                  pick={branch}
                  onPick={(pick) => setPicked({ project: project.id, pick })}
                />
              ))}
          </div>
        </Composer>
      </div>
    </section>
  )
}
