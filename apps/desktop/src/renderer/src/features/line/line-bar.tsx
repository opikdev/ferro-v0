import type { Line, Thread } from '@ferro/protocol'
import {
  GitMergeIcon,
  GitPullRequestIcon,
  Loading03Icon,
  Rocket01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { merge, setMergeWhenGreen, ship } from './store'

/** Sits on the composer while the line waits on the user to ship or merge, or on CI. */
export function LineBar({ thread, line, base }: { thread: Thread; line: Line; base: string }) {
  if (line.gate?.type === 'ship') {
    return (
      <Bar
        icon={Rocket01Icon}
        text={
          line.workflow === 'ship' ? 'Checks passed and the Reviewer approved' : 'Checks passed'
        }
      >
        <Button onClick={() => ship(thread.id)}>Ship change</Button>
      </Bar>
    )
  }
  const { pr } = line
  if (line.gate?.type === 'merge') {
    return (
      <Bar
        icon={GitMergeIcon}
        text={pr ? `PR #${pr.number} · CI passed` : `Committed on ${thread.worktree.branch}`}
      >
        {pr && <OpenLink url={pr.url} />}
        <Button onClick={() => merge(thread.id)}>
          {pr ? 'Squash and merge' : `Merge into ${base}`}
        </Button>
      </Bar>
    )
  }
  if (line.stage === 'merge' && pr && line.gate === null) {
    const fixing = pr.ci === 'failed' || thread.state === 'running'
    return (
      <Bar
        icon={fixing ? GitPullRequestIcon : Loading03Icon}
        spin={!fixing}
        text={`PR #${pr.number} · ${fixing ? `fixing CI, round ${line.rounds}` : 'waiting for CI'}`}
      >
        <OpenLink url={pr.url} />
        <MergeWhenGreen thread={thread} on={line.mergeWhenGreen} />
      </Bar>
    )
  }
  return null
}

function Bar({
  icon,
  spin = false,
  text,
  children,
}: {
  icon: IconSvgElement
  spin?: boolean
  text: string
  children: ReactNode
}) {
  return (
    <div className="mx-2.5 flex min-h-10 items-center gap-2 rounded-t-2xl bg-raised py-1 pr-1.5 pl-3 text-[12.5px] text-subtle-foreground">
      <Icon icon={icon} className={cn('flex-none', spin && 'animate-spin')} />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {children}
    </div>
  )
}

function OpenLink({ url }: { url: string }) {
  return (
    <Button variant="ghost" onClick={() => window.open(url)}>
      Open
    </Button>
  )
}

function MergeWhenGreen({ thread, on }: { thread: Thread; on: boolean }) {
  return (
    <span className="inline-flex h-7 items-center gap-2 px-2 whitespace-nowrap">
      <span id={`merge-when-green-${thread.id}`}>Merge when green</span>
      <Switch
        aria-labelledby={`merge-when-green-${thread.id}`}
        checked={on}
        onCheckedChange={(next) => setMergeWhenGreen(thread.id, next)}
      />
    </span>
  )
}
