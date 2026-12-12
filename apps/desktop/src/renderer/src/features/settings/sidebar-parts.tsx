import {
  AiBrain01Icon,
  Alert02Icon,
  ArrowLeft01Icon,
  Coins01Icon,
  CommandIcon,
  Folder01Icon,
  GithubIcon,
  Globe02Icon,
  Mic01Icon,
  Notification01Icon,
  Settings01Icon,
  UserGroupIcon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode, Ref } from 'react'

import { Icon } from '@/components/icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useThreads } from '@/features/threads/store'
import { UpdatePill } from '@/features/updates/update-pill'
import { cn } from '@/lib/utils'

import { dollars } from './money'
import { closeSettings, openSettings, type SettingsPage, showProject, useSettings } from './store'

export const PAGES: readonly { page: SettingsPage; label: string; icon: IconSvgElement }[] = [
  { page: 'projects', label: 'Projects', icon: Folder01Icon },
  { page: 'providers', label: 'Providers', icon: AiBrain01Icon },
  { page: 'agents', label: 'Agents', icon: UserGroupIcon },
  { page: 'github', label: 'GitHub', icon: GithubIcon },
  { page: 'budgets', label: 'Budgets', icon: Wallet01Icon },
  { page: 'notifications', label: 'Notifications', icon: Notification01Icon },
  { page: 'browser', label: 'Browser', icon: Globe02Icon },
  { page: 'dictation', label: 'Dictation', icon: Mic01Icon },
  { page: 'keyboard', label: 'Keyboard', icon: CommandIcon },
]

/** The sidebar while Settings is open: a way back, and its pages. */
export function SettingsNav() {
  const current = useSettings((state) => state.page)
  return (
    <div className="flex flex-col gap-px">
      <NavRow icon={ArrowLeft01Icon} onClick={closeSettings}>
        Settings
      </NavRow>
      <div className="h-2" />
      {PAGES.map(({ page, label, icon }) => (
        <NavRow
          key={page}
          icon={icon}
          selected={page === current}
          onClick={() => openSettings(page)}
        >
          {label}
        </NavRow>
      ))}
    </div>
  )
}

/** Today's spend, and a way into Settings, at the foot of the sidebar. */
/**
 * The sidebar's last card. It may be taller than its items, taking up space the groups above
 * leave; the items stay at its foot. `contentRef` measures the items alone.
 */
export function SidebarFoot({
  className,
  contentRef,
}: {
  className?: string
  contentRef?: Ref<HTMLDivElement>
}) {
  return (
    <div className={cn('flex flex-none flex-col justify-end rounded-xl bg-card p-1.5', className)}>
      <div ref={contentRef} className="flex flex-col gap-px">
        <UpdatePill />
        <TrustReview />
        <SpendMeter />
        <NavRow icon={Settings01Icon} onClick={() => openSettings()}>
          Settings
        </NavRow>
      </div>
    </div>
  )
}

/** A project whose setup waits for the user's trust. */
function TrustReview() {
  const project = useThreads((state) => state.projects.find((each) => each.trust === 'review'))
  if (!project) return null
  return (
    <NavRow icon={Alert02Icon} tone="attention" onClick={() => showProject(project.id)}>
      <span className="truncate">Review {project.name}'s setup</span>
    </NavRow>
  )
}

/** Hidden until there's spend or a budget to show; opens Budgets. */
function SpendMeter() {
  const spent = useSettings((state) => state.spentToday)
  const budget = useSettings((state) => state.settings?.dailyBudget ?? null)
  // The meter turns amber here, early enough to act before the budget runs out.
  const warnAt = useSettings((state) => state.settings?.warnAt ?? 100) / 100
  if (budget === null && spent === 0) return null
  const share = budget ? Math.min(1, spent / budget) : 0
  const warn = budget !== null && spent / budget >= warnAt
  const over = budget !== null && spent > budget
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={
              over
                ? `${dollars(spent - budget)} over budget today`
                : `${dollars(spent)} spent today`
            }
            onClick={() => openSettings('budgets')}
            className={cn(
              'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-hover',
              warn ? 'text-attention' : 'text-muted-foreground',
            )}
          />
        }
      >
        <Icon icon={Coins01Icon} />
        <span className="tabular-nums">
          {over ? `${dollars(spent - budget)} over` : `${dollars(spent)} today`}
        </span>
        {budget !== null && (
          <>
            <span className="h-1 flex-1 overflow-hidden rounded-xs bg-raised">
              <span
                className={cn('block h-full', warn ? 'bg-attention' : 'bg-subtle-foreground')}
                style={{ width: `${share * 100}%` }}
              />
            </span>
            <span className="tabular-nums">{dollars(budget)}</span>
          </>
        )}
      </TooltipTrigger>
      <TooltipContent>
        {budget === null
          ? `${dollars(spent)} today at API prices. Set a daily budget in Settings.`
          : `${dollars(spent)} of the ${dollars(budget)} daily budget today`}
      </TooltipContent>
    </Tooltip>
  )
}

function NavRow({
  icon,
  selected = false,
  tone = 'plain',
  onClick,
  children,
}: {
  icon: IconSvgElement
  selected?: boolean
  tone?: 'plain' | 'attention'
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-hover',
        tone === 'attention' ? 'text-attention' : 'text-foreground',
        selected && 'bg-selected hover:bg-selected',
      )}
    >
      <Icon
        icon={icon}
        size="md"
        className={tone === 'attention' ? 'text-attention' : 'text-subtle-foreground'}
      />
      {children}
    </button>
  )
}
