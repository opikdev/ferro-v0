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
  value: 'New' | 'Default' | 'Yours' | 'Matching' | 'On origin only'
  items: BranchRow[]
}

/** The sections to show, and how many branches wait for a search or a click. */
export interface BranchSections {
  sections: BranchSection[]
  more: number
}

/** Characters a typed name may have before git's own check; anything else isn't offered. */
const NAME = /^[\w./-]+$/
/** The user's own branches shown before a search, newest first. */
export const YOURS_SHOWN = 5

/**
 * The popover's sections. Before a search: the default, then the user's newest local branches
 * (threads' too, for a worktree: the checkout can't switch to one), the rest counted in `more`
 * until searched or shown. While searching: a free typed name first, offered as new, then every
 * match.
 */
export function branchSections({
  branches,
  defaultBranch,
  threads,
  workIn,
  query,
  showAll,
}: {
  branches: readonly Branch[]
  defaultBranch: string
  threads: readonly Thread[]
  workIn: WorkIn
  query: string
  showAll: boolean
}): BranchSections {
  const words = query.trim().toLowerCase()
  const rows = branches
    .filter((branch) => workIn === 'worktree' || branch.thread === null)
    .toSorted((a, b) => b.committedAt - a.committedAt)
    .map((branch): Extract<BranchRow, { kind: 'branch' }> => ({
      kind: 'branch',
      branch,
      thread: threads.find((thread) => thread.id === branch.thread),
    }))
  const first = rows.filter((row) => row.branch.name === defaultBranch)
  const own = rows.filter((row) => !row.branch.remote && row.branch.name !== defaultBranch)
  const remote = rows.filter((row) => row.branch.remote)

  if (words === '') {
    const yours = showAll ? own : own.slice(0, YOURS_SHOWN)
    const sections: BranchSection[] = [
      { value: 'Default', items: first },
      { value: 'Yours', items: yours },
      { value: 'On origin only', items: showAll ? remote : [] },
    ]
    return {
      sections: sections.filter((section) => section.items.length > 0),
      more: showAll ? 0 : own.length - yours.length + remote.length,
    }
  }

  const matches = (row: Extract<BranchRow, { kind: 'branch' }>) =>
    row.branch.name.toLowerCase().includes(words) ||
    (row.thread?.title.toLowerCase().includes(words) ?? false)
  const typed = query.trim()
  const taken = branches.some(
    (branch) => branch.name === typed || branch.name === `origin/${typed}`,
  )
  const searched: BranchSection[] = [
    { value: 'Matching', items: [...first, ...own].filter(matches) },
    { value: 'On origin only', items: remote.filter(matches) },
  ]
  const found = searched.filter((section) => section.items.length > 0)
  if (workIn === 'worktree' && !taken && NAME.test(typed)) {
    const created: BranchSection = { value: 'New', items: [{ kind: 'create', name: typed }] }
    // Enter takes the first row: a match, when there is one, rather than a new branch.
    return { sections: found.length > 0 ? [...found, created] : [created], more: 0 }
  }
  return { sections: found, more: 0 }
}
