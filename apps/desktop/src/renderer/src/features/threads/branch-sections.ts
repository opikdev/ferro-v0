import type { Branch, Thread, WorkIn } from '@ferro/protocol'

/** What a new thread starts from, and the new branch it works on when the user named one. */
export interface BranchPick {
  /** `null` for the default branch, or the checkout's own. */
  from: string | null
  /** A worktree's new branch; Ferro names one when `null`. */
  name: string | null
}

/** A row in the branch list: a branch to start from, or a new one named by the search. */
export type BranchRow =
  | { kind: 'branch'; branch: Branch; thread: Thread | undefined }
  | { kind: 'create'; name: string }

export interface BranchSection {
  value: 'Default' | 'Recent' | 'Threads' | 'On origin only' | 'New'
  items: BranchRow[]
  /** Remote-only branches left folded, which the section's label offers to show. */
  folded?: number
}

/** Characters a typed name may have before git's own check; anything else isn't offered. */
const NAME = /^[\w./-]+$/

/**
 * The popover's sections, in order: the default, the user's recent branches, open threads'
 * branches (a worktree only, since the checkout can't switch to one), then branches only the
 * remote has, folded until asked or searched. A typed name no branch has is offered as new.
 */
export function branchSections({
  branches,
  defaultBranch,
  threads,
  workIn,
  query,
  showRemote,
}: {
  branches: readonly Branch[]
  defaultBranch: string
  threads: readonly Thread[]
  workIn: WorkIn
  query: string
  showRemote: boolean
}): BranchSection[] {
  const words = query.trim().toLowerCase()
  const rows = branches.map((branch): BranchRow => ({
    kind: 'branch',
    branch,
    thread: threads.find((thread) => thread.id === branch.thread),
  }))
  const matches = (row: BranchRow) =>
    row.kind === 'branch' &&
    (row.branch.name.toLowerCase().includes(words) ||
      (row.thread?.title.toLowerCase().includes(words) ?? false))
  const shown = rows.filter((row) => words === '' || matches(row))
  const of = (pick: (branch: Branch, row: BranchRow) => boolean) =>
    shown.filter((row) => row.kind === 'branch' && pick(row.branch, row))

  const remote = of((branch) => branch.remote)
  const unfold = showRemote || words !== ''
  const sections: BranchSection[] = [
    { value: 'Default', items: of((branch) => branch.name === defaultBranch) },
    {
      value: 'Recent',
      items: of(
        (branch) => !branch.remote && branch.name !== defaultBranch && branch.thread === null,
      ),
    },
    {
      value: 'Threads',
      items: workIn === 'worktree' ? of((branch) => branch.thread !== null) : [],
    },
    {
      value: 'On origin only',
      items: unfold ? remote : [],
      ...(!unfold && remote.length > 0 && { folded: remote.length }),
    },
  ]
  const typed = query.trim()
  const taken = branches.some(
    (branch) => branch.name === typed || branch.name === `origin/${typed}`,
  )
  if (workIn === 'worktree' && typed !== '' && !taken && NAME.test(typed)) {
    sections.push({ value: 'New', items: [{ kind: 'create', name: typed }] })
  }
  return sections.filter((section) => section.items.length > 0 || section.folded)
}
