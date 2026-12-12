import type { ProjectId } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { ownProjects } from '@/features/threads/compose-project'
import { useThreads } from '@/features/threads/store'

import { startWithoutProject } from './first-run'
import { ProjectStep } from './project-step'
import { isReady, useSetup } from './readiness'
import { SetupMark } from './setup-mark'
import { DoneLine, ProviderSection, type Step } from './steps'

/** How long "All set" shows before the composer takes over. */
const SETTLE_MS = 900

/**
 * What's in the way of the first thread: an AI account, and then a project or Start, side by
 * side so a slow install doesn't hold up picking projects. Without a project, each thread works
 * in a folder of its own. Git isn't asked for; a project that wants it offers it. Only what Ferro can't work out itself is asked; once nothing is in the way it
 * moves on by itself.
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
  // Once asked for, projects stay on screen as a done line, so adding one doesn't jump the view.
  const [askedProject, setAskedProject] = useState(needsProject)
  if (needsProject && !askedProject) setAskedProject(true)
  const done = step === null && !needsProject
  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(onDone, SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [done, onDone])

  const { title, detail } = heading(step, needsProject)
  return (
    <div className="flex w-full max-w-[460px] flex-col text-center [&_[data-slot=step-actions]]:justify-center">
      <SetupMark connected={connected} />
      <h2 className="text-[22px] font-medium tracking-[-0.02em]">{title}</h2>
      {detail && <p className="mt-1.5 text-[14px] text-balance text-muted-foreground">{detail}</p>}
      <div aria-live="polite">
        <ProviderSection project={project} />
        {needsProject ? (
          <ProjectStep onStart={step === null ? startWithoutProject : null} />
        ) : (
          askedProject && (
            <DoneLine detail={null}>{addedLine(projects.map((each) => each.name))}</DoneLine>
          )
        )}
      </div>
    </div>
  )
}

function heading(step: Step | null, needsProject: boolean): { title: string; detail: string } {
  if (step === 'provider') {
    return {
      title: 'Connect an AI account',
      detail: 'Sign in with one you already use. Its agents do the work you ask for.',
    }
  }
  if (needsProject) {
    return {
      title: 'Ready to start',
      detail: 'Start now, or add a project for agents to work in. You can add one any time.',
    }
  }
  return { title: 'All set', detail: '' }
}

function addedLine(names: readonly string[]): string {
  const [first] = names
  if (names.length === 1) return `Added ${first}`
  return `Added ${first} and ${names.length - 1} more`
}
