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
import { Progress } from '@/components/ui/progress'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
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
    <SidebarMenu className="gap-px">
      <SidebarMenuItem className="mb-2.25">
        <NavRow icon={ArrowLeft01Icon} onClick={closeSettings}>
          Settings
        </NavRow>
      </SidebarMenuItem>
      {PAGES.map(({ page, label, icon }) => (
        <SidebarMenuItem key={page}>
          <NavRow icon={icon} selected={page === current} onClick={() => openSettings(page)}>
            {label}
          </NavRow>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

/** Today's spend, and a way into Settings, at the foot of the sidebar. */
/**
 * The sidebar's last section. It may be taller than its items, taking up space the groups above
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
    <div className={cn('flex flex-none flex-col justify-end p-1.5', className)}>
      <div ref={contentRef}>
        <SidebarMenu className="gap-px">
          <UpdatePill />
          <TrustReview />
          <SpendMeter />
          <SidebarMenuItem>
            <NavRow icon={Settings01Icon} onClick={() => openSettings()}>
              Settings
            </NavRow>
          </SidebarMenuItem>
        </SidebarMenu>
      </div>
    </div>
  )
}

/** A project whose setup waits for the user's trust. */
function TrustReview() {
  const project = useThreads((state) => state.projects.find((each) => each.trust === 'review'))
  if (!project) return null
  return (
    <SidebarMenuItem>
      <NavRow icon={Alert02Icon} tone="attention" onClick={() => showProject(project.id)}>
        <span className="truncate">Review {project.name}'s setup</span>
      </NavRow>
    </SidebarMenuItem>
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
    <SidebarMenuItem>
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton
              aria-label={
                over
                  ? `${dollars(spent - budget)} over budget today`
                  : `${dollars(spent)} spent today`
              }
              onClick={() => openSettings('budgets')}
              className={cn(
                'h-auto py-1.5 text-[12px]',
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
              <Progress
                value={share * 100}
                className={cn(
                  'flex-1 flex-nowrap gap-0 [&_[data-slot=progress-track]]:rounded-xs [&_[data-slot=progress-track]]:bg-raised',
                  warn
                    ? '[&_[data-slot=progress-indicator]]:bg-attention'
                    : '[&_[data-slot=progress-indicator]]:bg-subtle-foreground',
                )}
              />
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
    </SidebarMenuItem>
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
    <SidebarMenuButton
      isActive={selected}
      aria-current={selected ? 'page' : undefined}
      onClick={onClick}
      className={cn('h-7.5', tone === 'attention' && 'text-attention')}
    >
      <Icon
        icon={icon}
        size="md"
        className={tone === 'attention' ? 'text-attention' : 'text-subtle-foreground'}
      />
      {children}
    </SidebarMenuButton>
  )
}
