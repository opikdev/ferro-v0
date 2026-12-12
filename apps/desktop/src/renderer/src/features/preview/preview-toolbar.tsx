import type { Terminal } from '@ferro/protocol'
import {
  ArrowLeft01Icon,
  ArrowReloadHorizontalIcon,
  ArrowRight01Icon,
  Cancel01Icon,
  ComputerIcon,
  LinkSquare02Icon,
  MoreHorizontalIcon,
  PlayCircleIcon,
  SmartPhone01Icon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
} from '@hugeicons/core-free-icons'
import type { ReactNode, Ref } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLayout } from '@/features/layout/store'

import { formatChord } from '../../../../shared/commands'
import { AddressField, type AddressFieldHandle } from './address-field'
import { DEVICES, RESPONSIVE } from './devices'
import type { PageState } from './use-page'

export interface PageActions {
  back: () => void
  forward: () => void
  reload: () => void
  stop: () => void
  hardReload: () => void
  go: (address: string) => void
  focusPage: () => void
  openInBrowser: () => void
  copyAddress: () => void
  screenshot: () => void
  resetZoom: () => void
  devtools: () => void
}

/** Preview's chrome: history, reload, the address, the server it shows, the screen, more. */
export function PreviewToolbar({
  page,
  blank,
  server,
  device,
  onDevice,
  flash,
  zoom,
  actions,
  address,
}: {
  page: PageState
  /** No page is open yet. */
  blank: boolean
  server: Terminal | null
  device: string
  onDevice: (device: string) => void
  flash: boolean
  /** The page's zoom in percent, when it isn't the size the card gave it. */
  zoom: number | null
  actions: PageActions
  address: Ref<AddressFieldHandle>
}) {
  return (
    <div
      role="toolbar"
      aria-label="Browser"
      className="@container flex h-[34px] flex-none items-center gap-1.5 bg-raised px-2 text-subtle-foreground"
    >
      {page.canGoBack && (
        <IconAction icon={ArrowLeft01Icon} label="Back" command="back" onClick={actions.back} />
      )}
      {page.canGoForward && (
        <IconAction
          icon={ArrowRight01Icon}
          label="Forward"
          command="forward"
          onClick={actions.forward}
        />
      )}
      {page.loading ? (
        <IconAction icon={Cancel01Icon} label="Stop loading" onClick={actions.stop} />
      ) : (
        !blank && (
          <IconAction
            icon={ArrowReloadHorizontalIcon}
            label="Reload"
            command="refresh"
            onClick={actions.reload}
          />
        )
      )}
      <AddressField
        url={page.url}
        flash={flash}
        onGo={actions.go}
        onLeave={actions.focusPage}
        handle={address}
      />
      {zoom !== null && <ZoomChip zoom={zoom} onReset={actions.resetZoom} />}
      {server && <ServerChip server={server} />}
      <DeviceMenu device={device} onDevice={onDevice} />
      <span className={blank ? 'hidden' : 'hidden @min-[480px]:contents'}>
        <IconAction
          icon={LinkSquare02Icon}
          label="Open in default browser"
          onClick={actions.openInBrowser}
        />
      </span>
      <MoreMenu actions={actions} />
    </div>
  )
}

/** The page is zoomed in or out; a click puts it back. */
function ZoomChip({ zoom, onReset }: { zoom: number; onReset: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="pick"
            aria-label={`Zoomed to ${zoom}%, reset`}
            onClick={onReset}
            className="flex-none text-foreground tabular-nums"
          />
        }
      >
        <Icon icon={zoom > 100 ? ZoomInAreaIcon : ZoomOutAreaIcon} size="sm" />
        {zoom}%
      </TooltipTrigger>
      <TooltipContent>Reset zoom</TooltipContent>
    </Tooltip>
  )
}

/** The dev server the page comes from; a click shows its output. */
function ServerChip({ server }: { server: Terminal }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Badge
            // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
            render={<button type="button" />}
            tone="progress"
            aria-label={`Show the dev server: ${server.command}`}
            onClick={() => useLayout.getState().show('devServer')}
            className="max-w-40 min-w-0 px-2.5 hover:bg-progress-tint/80 @max-[420px]:hidden"
          />
        }
      >
        <Icon icon={PlayCircleIcon} size="sm" />
        <span className="truncate font-mono tracking-normal">{server.command}</span>
      </TooltipTrigger>
      <TooltipContent>Show the dev server</TooltipContent>
    </Tooltip>
  )
}

function DeviceMenu({ device, onDevice }: { device: string; onDevice: (device: string) => void }) {
  const chosen = DEVICES.find((each) => each.id === device)
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Screen size: ${chosen?.name ?? 'Responsive'}`}
                  className={chosen ? 'text-foreground' : undefined}
                />
              }
            />
          }
        >
          <Icon icon={chosen ? SmartPhone01Icon : ComputerIcon} />
        </TooltipTrigger>
        <TooltipContent>Screen size</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuRadioGroup value={device} onValueChange={(value) => onDevice(String(value))}>
          <DropdownMenuRadioItem value={RESPONSIVE}>Fit the card</DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          {DEVICES.map((each) => (
            <DropdownMenuRadioItem key={each.id} value={each.id}>
              {each.name}
              <DropdownMenuShortcut>
                {each.width} × {each.height}
              </DropdownMenuShortcut>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function MoreMenu({ actions }: { actions: PageActions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label="More preview actions" />}
      >
        <Icon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <Item onClick={actions.openInBrowser}>Open in default browser</Item>
        <Item onClick={actions.copyAddress}>Copy address</Item>
        <Item onClick={actions.screenshot}>Add a screenshot to the message</Item>
        <DropdownMenuSeparator />
        <Item onClick={actions.hardReload} keys="mod+shift+r">
          Reload without cache
        </Item>
        <Item onClick={actions.devtools} keys="alt+mod+i">
          Developer tools
        </Item>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Item({
  onClick,
  keys,
  children,
}: {
  onClick: () => void
  keys?: string
  children: ReactNode
}) {
  return (
    <DropdownMenuItem onClick={onClick}>
      {children}
      {keys && <DropdownMenuShortcut>{formatChord(keys)}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  )
}
