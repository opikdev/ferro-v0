import type { Project, WorkIn } from '@ferro/protocol'
import { ArrowDown01Icon, GitBranchIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox'
import { useFetched } from '@/features/daemon/use-fetched'

import { BAR_CHIP } from './bar-chip'

/**
 * The branch a new thread works from: a worktree starts from it and its change goes back into
 * it; the checkout switches to it.
 */
export function BranchPicker({
  project,
  workIn,
  branch,
  onPick,
}: {
  project: Project
  workIn: WorkIn
  /** The one picked, or `null` for the default: the default branch, or the checkout's own. */
  branch: string | null
  onPick: (branch: string) => void
}) {
  const listed = useFetched(
    project.id,
    () => window.ferro.request('project.branches', { project: project.id }),
    0,
  )
  const branches = listed.state === 'ready' ? listed.value : []
  const checkedOut = branches.find((each) => each.current)?.name
  const shown =
    branch ??
    (workIn === 'checkout' ? (checkedOut ?? project.defaultBranch) : project.defaultBranch)
  return (
    <Combobox
      autoHighlight
      items={branches.map((each) => each.name)}
      value={shown}
      onValueChange={(next) => {
        if (next) onPick(next)
      }}
    >
      <ComboboxTrigger aria-label="Branch" className={BAR_CHIP}>
        <Icon icon={GitBranchIcon} />
        {workIn === 'checkout' ? 'on' : 'from'}
        <span className="truncate font-mono text-[12px] text-subtle-foreground">{shown}</span>
        <Icon icon={ArrowDown01Icon} />
      </ComboboxTrigger>
      <ComboboxContent placeholder="Find a branch…">
        <ComboboxEmpty>No branch matches.</ComboboxEmpty>
        <ComboboxList>
          {(name: string) => {
            const each = branches.find((candidate) => candidate.name === name)
            return (
              <ComboboxItem key={name} value={name}>
                <span className="truncate font-mono text-[12px]">{name}</span>
                {each?.current && <span className="text-[11.5px] text-faint">checked out</span>}
                {name === project.defaultBranch && !each?.current && (
                  <span className="text-[11.5px] text-faint">default</span>
                )}
                {each?.remote && <span className="text-[11.5px] text-faint">remote</span>}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
