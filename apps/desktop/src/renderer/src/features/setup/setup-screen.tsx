import type { ProjectId } from '@ferro/protocol'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { ownProjects } from '@/features/threads/compose-project'
import { useThreads } from '@/features/threads/store'

import { startWithoutProject } from './first-run'
import { ProjectStep } from './project-step'
import { isReady, useSetup } from './readiness'
import { SetupMark } from './setup-mark'
import { DoneLine, ProviderSection, type Step } from './steps'

type Page = 'accounts' | 'projects'

/**
 * What's in the way of the first thread, one page at a time: an AI account, then projects. Each
 * page has one main button; nothing moves on by itself, so connecting a second account or ticking
 * projects is never cut short. Only the pages this Mac needs are shown.
 */
export function SetupScreen({
  step,
  needsProject,
  project,
  onDone,
}: {
  /** `null` once an AI account is connected. */
  step: Step | null
  needsProject: boolean
  project: ProjectId | null
  onDone: () => void
}) {
  const providers = useSetup((state) => state.readiness?.providers)
  const connected = (providers ?? []).filter(isReady).map((each) => each.provider)
  const projects = ownProjects(useThreads((state) => state.projects))
  // A page once needed stays, so the count and Back don't shift as things get done.
  const [askedAccount, setAskedAccount] = useState(step !== null)
  if (step !== null && !askedAccount) setAskedAccount(true)
  const [askedProject, setAskedProject] = useState(needsProject)
  if (needsProject && !askedProject) setAskedProject(true)
  const pages: Page[] = []
  if (askedAccount) pages.push('accounts')
  if (askedProject) pages.push('projects')
  const [at, setAt] = useState(0)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const page = pages[Math.min(at, pages.length - 1)] ?? 'accounts'
  const last = at >= pages.length - 1
  const next = () => {
    if (last) {
      startWithoutProject()
      onDone()
    } else setAt(at + 1)
  }

  const { title, detail } = HEADINGS[page]
  return (
    <div className="flex w-full max-w-[460px] flex-col text-center">
      <SetupMark connected={connected} />
      {pages.length > 1 && (
        <p className="mb-1.5 text-[12px] text-faint tabular-nums">
          Step {at + 1} of {pages.length}
        </p>
      )}
      <h2 className="text-[22px] font-medium tracking-[-0.02em]">{title}</h2>
      <p className="mt-1.5 text-[14px] text-balance text-muted-foreground">{detail}</p>
      <div aria-live="polite">
        {page === 'accounts' ? (
          <>
            <ProviderSection project={project} />
            <div className="mt-5 flex justify-end">
              <Button disabled={step !== null} onClick={next}>
                {last ? 'Start' : 'Continue'}
              </Button>
            </div>
          </>
        ) : (
          <>
            {projects.length > 0 && (
              <DoneLine detail={null}>{addedLine(projects.map((each) => each.name))}</DoneLine>
            )}
            <ProjectStep
              ticked={ticked}
              onTicked={setTicked}
              onBack={at > 0 ? () => setAt(at - 1) : null}
              onStart={next}
            />
          </>
        )}
      </div>
    </div>
  )
}

const HEADINGS: Record<Page, { title: string; detail: string }> = {
  accounts: {
    title: 'Connect an AI account',
    detail: 'Sign in with one you already use. Its agents do the work you ask for.',
  },
  projects: {
    title: 'Add your projects',
    detail: 'Folders for agents to work in. Optional: you can add one any time.',
  },
}

function addedLine(names: readonly string[]): string {
  const [first] = names
  if (names.length === 1) return `Added ${first}`
  return `Added ${first} and ${names.length - 1} more`
}
