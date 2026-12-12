import type { ProjectId } from '@ferro/protocol'

import { Card } from '@/components/ui/card'

import { useSetup } from './readiness'
import { GitHubStep } from './steps'

/** GitHub, offered above the composer for a project on GitHub until the user says not now. */
export function GitHubOffer({ project }: { project: ProjectId | null }) {
  const github = useSetup((state) => state.readiness?.github ?? null)
  const githubLater = useSetup((state) => state.githubLater)
  const githubNeeded =
    github !== null && !githubLater && (!github.installed || github.signedIn === 'no')
  return githubNeeded ? (
    <Card
      aria-label="Setup"
      aria-live="polite"
      className="w-[min(680px,100%)] gap-3 border-0 bg-raised px-4.5 py-4 shadow-none"
    >
      <GitHubStep installed={github.installed} project={project} />
    </Card>
  ) : null
}
