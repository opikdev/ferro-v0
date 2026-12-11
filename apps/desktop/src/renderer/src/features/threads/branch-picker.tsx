import type { Project } from '@ferro/protocol'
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

/** Which branch a new thread's worktree starts from, and its change goes back into. */
export function BranchPicker({
  project,
  branch,
  label,
  onPick,
}: {
  project: Project
  branch: string
  /** What the trigger says before the branch, such as "New worktree from". */
  label: string
  onPick: (branch: string) => void
}) {
  const listed = useFetched(
    project.id,
    () => window.ferro.request('project.branches', { project: project.id }),
    0,
  )
  const branches = listed.state === 'ready' ? listed.value : []
  return (
    <Combobox
      autoHighlight
      items={branches.map((each) => each.name)}
      value={branch}
      onValueChange={(next) => {
        if (next) onPick(next)
      }}
    >
      <ComboboxTrigger className="inline-flex h-6.5 min-w-0 items-center gap-1.5 rounded-md px-1.5 whitespace-nowrap outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-hover data-popup-open:text-foreground">
        <Icon icon={GitBranchIcon} />
        {label}
        <span className="truncate font-mono text-[12px] text-subtle-foreground">{branch}</span>
        <Icon icon={ArrowDown01Icon} />
      </ComboboxTrigger>
      <ComboboxContent placeholder="Find a branch…">
        <ComboboxEmpty>No branch matches.</ComboboxEmpty>
        <ComboboxList>
          {(name: string) => (
            <ComboboxItem key={name} value={name}>
              <span className="truncate font-mono text-[12px]">{name}</span>
              {name === project.defaultBranch && (
                <span className="text-[11.5px] text-faint">default</span>
              )}
              {branches.find((each) => each.name === name)?.remote && (
                <span className="text-[11.5px] text-faint">remote</span>
              )}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
