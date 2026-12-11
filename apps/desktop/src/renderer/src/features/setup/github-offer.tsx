import type { ProjectId } from '@ferro/protocol'
import type { ReactNode } from 'react'

import { useSetup } from './readiness'
import { GitHubStep } from './steps'

/** GitHub, offered above the composer for a project on GitHub until the user says not now. */
export function GitHubOffer({ project }: { project: ProjectId | null }) {
  const github = useSetup((state) => state.readiness?.github ?? null)
  const githubLater = useSetup((state) => state.githubLater)
  const githubNeeded =
    github !== null && !githubLater && (!github.installed || github.signedIn === 'no')
  return githubNeeded ? (
    <Card>
      <GitHubStep installed={github.installed} project={project} />
    </Card>
  ) : null
}

function Card({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Setup"
      aria-live="polite"
      className="w-[min(680px,100%)] rounded-xl bg-raised px-4.5 py-4"
    >
      {children}
    </section>
  )
}
