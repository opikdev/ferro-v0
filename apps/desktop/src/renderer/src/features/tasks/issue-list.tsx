import type { Issue, Project } from '@ferro/protocol'
import { GithubIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { useFetched } from '@/features/daemon/use-fetched'

/** Issues shown to start from; the rest stay on GitHub. */
const SHOWN = 6

/** The project's open GitHub issues, to start work from; nothing when it has none. */
export function IssueList({
  project,
  onPick,
}: {
  project: Project
  onPick: (issue: Issue) => void
}) {
  const issues = useFetched(
    project.id,
    () => window.ferro.request('issue.list', { project: project.id }),
    0,
  )
  if (issues.state !== 'ready' || issues.value.length === 0) return null

  return (
    <section aria-label="Open issues" className="w-[min(680px,100%)]">
      <h2 className="flex items-center gap-2 px-1 pb-1.5 text-[12px] text-muted-foreground">
        <Icon icon={GithubIcon} />
        Open issues on GitHub
      </h2>
      <ul>
        {issues.value.slice(0, SHOWN).map((issue) => (
          <li key={issue.number}>
            <button
              type="button"
              onClick={() => onPick(issue)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span className="w-9 flex-none text-[12px] text-muted-foreground tabular-nums">
                #{issue.number}
              </span>
              <span className="truncate">{issue.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What a thread started from an issue is asked; the number lets its pull request close it. */
export function issuePrompt(issue: Issue): string {
  const body = issue.body.trim()
  return `Resolve GitHub issue #${issue.number}: ${issue.title}${body ? `\n\n${body}` : ''}\n\n${issue.url}`
}
