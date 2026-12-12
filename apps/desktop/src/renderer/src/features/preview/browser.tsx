import type { Terminal, Thread } from '@ferro/protocol'
import {
  Alert02Icon,
  RotateClockwiseIcon,
  WifiDisconnected02Icon,
} from '@hugeicons/core-free-icons'
import type { WebviewTag } from 'electron'
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'

import { IconAction } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { useLayout } from '@/features/layout/store'
import { usePlaceCommand } from '@/features/layout/use-place-command'
import { showInfo } from '@/features/notices/show'
import { Quiet } from '@/features/terminals/terminal-parts'

import type { Address } from '../../../../shared/preview'
import { previewPartition, shownAddress } from '../../../../shared/preview'
import type { AddressFieldHandle } from './address-field'
import { DEVICES, fitDevice, RESPONSIVE } from './devices'
import { PageFind } from './page-find'
import { type PageActions, PreviewToolbar } from './preview-toolbar'
import { screenshotToMessage } from './screenshot'
import { BLOCKED, usePage } from './use-page'

/** How long the address field glows after the page followed its server to a new port. */
const FLASH_MS = 600
/** The page at the size the card gave it, in percent. */
const FULL_SIZE = 100
/** A server may print its address a moment before it listens, so a refused page is tried again. */
const RETRIES = 5
const RETRY_MS = 1000
/** Chromium's code for a refused connection. */
const REFUSED = -102
/** The developer tools take this much of the card when they open; neither part gets smaller than PANEL_MIN. */
const DEVTOOLS_SIZE = '50%'
const PANEL_MIN = '120px'
/** The line above a device's screen, with its size and the rotate button. */
const DEVICE_LABEL_HEIGHT = 28

/**
 * The page a thread's dev server serves, in a `<webview>` the main process keeps to local
 * addresses (`main/preview.ts`). It follows the server to a new port and keeps its history.
 */
export function Browser({
  thread,
  server,
  url,
}: {
  thread: Thread
  server: Terminal
  url: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLElement>(null)
  const address = useRef<AddressFieldHandle>(null)
  const [page, setPage] = useState<WebviewTag | null>(null)
  const state = usePage(page)
  // The first address only: later ones go through loadURL, so a render never reloads the page.
  const [firstUrl] = useState(url)
  const [device, setDevice] = useState(RESPONSIVE)
  const [rotated, setRotated] = useState(false)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [finding, setFinding] = useState(false)
  const [elsewhere, setElsewhere] = useState<string | null>(null)
  const [flash, setFlash] = useState(false)
  const attach = useCallback(
    (element: HTMLElement | null) => setPage(isWebview(element) ? element : null),
    [],
  )
  const ready = state.guest !== null
  const [retries, setRetries] = useState(0)
  // Each opening docks the tools into a new panel, numbered so it mounts afresh; null is closed.
  const [devtools, setDevtools] = useState<number | null>(null)
  const closeDevtools = useCallback(() => {
    setDevtools(null)
    if (state.guest !== null) void window.ferro.preview.devtools(state.guest, null)
  }, [state.guest])
  useEffect(() => {
    if (!page) return undefined
    const closed = () => setDevtools(null)
    page.addEventListener('devtools-closed', closed)
    return () => {
      page.removeEventListener('devtools-closed', closed)
    }
  }, [page])

  useEffect(() => {
    const element = stage.current
    if (!element) return undefined
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(
    () =>
      window.ferro.preview.onBlocked((blocked) => {
        if (blocked.guest === state.guest) setElsewhere(blocked.url)
      }),
    [state.guest],
  )

  const chosen = DEVICES.find((each) => each.id === device)
  const fitted = chosen
    ? fitDevice(chosen, rotated, { width: room.width, height: room.height - DEVICE_LABEL_HEIGHT })
    : null
  const scale = fitted?.scale ?? 1
  useEffect(() => {
    // The page lays out at the device's width; zooming out shows all of it in a smaller card.
    if (page && ready) page.setZoomFactor(scale)
  }, [page, ready, scale])
  // What ⌘+ and ⌘− made of the page, at the fit it was zoomed from; a new fit starts it afresh.
  const [zoomedFrom, setZoomedFrom] = useState<{ factor: number; scale: number } | null>(null)
  const onZoom = useEffectEvent((factor: number) => setZoomedFrom({ factor, scale }))
  useEffect(
    () =>
      window.ferro.preview.onZoom((zoomed) => {
        if (zoomed.guest === state.guest) onZoom(zoomed.factor)
      }),
    [state.guest],
  )
  const zoomed =
    zoomedFrom?.scale === scale ? Math.round((zoomedFrom.factor / scale) * 100) : FULL_SIZE

  // When the server comes back on another port, the page follows it, keeping its path.
  const followServer = useEffectEvent((before: string) => {
    const shown = URL.parse(state.url ?? '')
    const old = URL.parse(before)
    if (!page || !ready || !shown || !old || shown.origin !== old.origin) return
    setRetries(0)
    void page.loadURL(new URL(`${shown.pathname}${shown.search}${shown.hash}`, url).toString())
    setFlash(true)
    setTimeout(() => setFlash(false), FLASH_MS)
  })
  const lastServer = useRef(url)
  useEffect(() => {
    const before = lastServer.current
    lastServer.current = url
    if (before !== url) followServer(before)
  }, [url])

  const failed = state.failure?.code
  useEffect(() => {
    if (failed !== REFUSED || retries >= RETRIES) return undefined
    const retry = setTimeout(() => {
      setRetries((count) => count + 1)
      page?.reload()
    }, RETRY_MS)
    return () => clearTimeout(retry)
  }, [failed, retries, page])

  const actions: PageActions = {
    back: () => page?.goBack(),
    forward: () => page?.goForward(),
    reload: () => {
      setRetries(0)
      page?.reload()
    },
    stop: () => page?.stop(),
    hardReload: () => page?.reloadIgnoringCache(),
    go: (to: NonNullable<Address>) => {
      if ('show' in to) {
        setElsewhere(null)
        setRetries(0)
        void page?.loadURL(to.show)
      } else setElsewhere(to.elsewhere)
    },
    focusPage: () => page?.focus(),
    openInBrowser: () => window.open(state.url ?? url),
    copyAddress: () => void window.ferro.copyText(state.url ?? url),
    screenshot: () => {
      if (state.guest !== null) void screenshotToMessage(thread.id, state.guest)
    },
    resetZoom: () => {
      page?.setZoomFactor(scale)
      setZoomedFrom(null)
    },
    devtools: () => {
      if (devtools !== null) closeDevtools()
      else setDevtools((opened) => (opened ?? 0) + 1)
    },
    clearSiteData: () =>
      void window.ferro.preview.clearSiteData(previewPartition(thread.project)).then(() => {
        showInfo('Cleared the preview’s cookies and storage')
        page?.reload()
        return undefined
      }),
  }
  usePlaceCommand('refresh', root, actions.reload, () => ready)
  usePlaceCommand('hardRefresh', root, actions.hardReload, () => ready)
  usePlaceCommand('back', root, actions.back, () => state.canGoBack)
  usePlaceCommand('forward', root, actions.forward, () => state.canGoForward)
  usePlaceCommand('focusAddress', root, () => address.current?.focus())
  usePlaceCommand('devtools', root, actions.devtools, () => ready)
  usePlaceCommand(
    'find',
    root,
    () => setFinding(true),
    () => ready,
  )

  const blocked = elsewhere ?? (state.failure?.code === BLOCKED ? state.failure.url : null)
  const unreachable =
    state.failure &&
    state.failure.code !== BLOCKED &&
    (state.failure.code !== REFUSED || retries >= RETRIES)
      ? state.failure
      : null

  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-background ring-1 ring-border">
        <PreviewToolbar
          page={state}
          server={server}
          device={device}
          onDevice={setDevice}
          flash={flash}
          zoom={zoomed === FULL_SIZE ? null : zoomed}
          actions={actions}
          address={address}
        />
        <div className="relative h-0.5 flex-none overflow-hidden">
          {state.loading && (
            <span className="absolute inset-y-0 left-0 w-1/4 animate-page-load bg-progress motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
          )}
        </div>
        {blocked !== null && <ElsewhereNotice url={blocked} onDismiss={() => setElsewhere(null)} />}
        <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
          <ResizablePanel id="page" minSize={PANEL_MIN} className="flex min-h-0 flex-col">
            <section
              ref={stage}
              aria-label={`Browser showing ${shownAddress(state.url ?? url)}`}
              className="relative flex min-h-0 flex-1 flex-col items-center justify-center"
            >
              {chosen && fitted && (
                <div className="flex h-7 flex-none items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums">
                  {rotated
                    ? `${chosen.height} × ${chosen.width}`
                    : `${chosen.width} × ${chosen.height}`}
                  {fitted.scale < 1 && ` · ${Math.round(fitted.scale * 100)}%`}
                  <IconAction
                    icon={RotateClockwiseIcon}
                    label="Rotate"
                    className="size-6"
                    onClick={() => setRotated((turned) => !turned)}
                  />
                </div>
              )}
              <webview
                ref={attach}
                src={firstUrl}
                partition={previewPartition(thread.project)}
                // Popups go through main's window-open handler: local pages load here, others leave.
                {...POPUPS}
                style={fitted ? { width: fitted.width, height: fitted.height } : undefined}
                className={
                  fitted
                    ? 'flex-none bg-white ring-1 ring-border'
                    : 'min-h-0 w-full flex-1 bg-white'
                }
              />
              {unreachable && (
                <Overlay>
                  <Quiet
                    icon={WifiDisconnected02Icon}
                    title={`Couldn’t reach ${URL.parse(unreachable.url)?.host ?? unreachable.url}`}
                    hint="The server may have stopped or moved to another port."
                  >
                    <Button variant="secondary" onClick={actions.reload}>
                      Reload
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => useLayout.getState().show('devServer')}
                    >
                      Show the dev server
                    </Button>
                  </Quiet>
                </Overlay>
              )}
              {state.failure?.code === REFUSED && !unreachable && (
                <Overlay>
                  <Quiet
                    icon={WifiDisconnected02Icon}
                    title={`Connecting to ${URL.parse(state.failure.url)?.host ?? 'the server'}…`}
                    hint="The server is still starting up."
                  />
                </Overlay>
              )}
              {state.gone && (
                <Overlay>
                  <Quiet
                    icon={Alert02Icon}
                    title="The page stopped responding"
                    hint="Reloading starts it again."
                  >
                    <Button variant="secondary" onClick={actions.reload}>
                      Reload
                    </Button>
                  </Quiet>
                </Overlay>
              )}
              {finding && page && (
                <PageFind
                  page={page}
                  onClose={() => {
                    setFinding(false)
                    page.focus()
                  }}
                />
              )}
            </section>
          </ResizablePanel>
          {devtools !== null && state.guest !== null && (
            <>
              <ResizableHandle className="bg-raised" />
              <ResizablePanel id="devtools" defaultSize={DEVTOOLS_SIZE} minSize={PANEL_MIN}>
                <DevtoolsPanel
                  key={devtools}
                  partition={previewPartition(thread.project)}
                  onReady={(panel) => {
                    if (state.guest !== null) void window.ferro.preview.devtools(state.guest, panel)
                  }}
                />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
    </div>
  )
}

/**
 * A blank page in the preview's session for the page's developer tools to load into: main
 * docks them here once it's ready. It must not navigate anywhere first.
 */
function DevtoolsPanel({
  partition,
  onReady,
}: {
  partition: string
  onReady: (panel: number) => void
}) {
  const [panel, setPanel] = useState<WebviewTag | null>(null)
  const ready = useEffectEvent(onReady)
  useEffect(() => {
    if (!panel) return undefined
    let docked = false
    const dock = () => {
      if (docked) return
      docked = true
      ready(panel.getWebContentsId())
    }
    panel.addEventListener('dom-ready', dock)
    return () => {
      panel.removeEventListener('dom-ready', dock)
    }
  }, [panel])
  return (
    <webview
      ref={(element: HTMLElement | null) => setPanel(isWebview(element) ? element : null)}
      src="about:blank"
      partition={partition}
      className="h-full w-full bg-card"
    />
  )
}

/** React drops `true` for an attribute it doesn't know, and the webview only checks it is set. */
const POPUPS: Record<string, string> = { allowpopups: '' }

/** Covers the page with a message, keeping the page under it for a reload. */
function Overlay({ children }: { children: ReactNode }) {
  return <div className="absolute inset-0 z-10 flex bg-card">{children}</div>
}

/** The page tried to leave for a site elsewhere; the browser can have it. */
function ElsewhereNotice({ url, onDismiss }: { url: string; onDismiss: () => void }) {
  const host = URL.parse(url)?.host ?? url
  return (
    <output className="flex flex-none items-center gap-2 bg-raised py-1 pr-1 pl-3 text-[12.5px] text-subtle-foreground">
      <span className="min-w-0 flex-1">Browser only opens local addresses.</span>
      <Button
        variant="ghost"
        size="pick"
        onClick={() => {
          window.open(url)
          onDismiss()
        }}
      >
        Open {host} in default browser
      </Button>
      <Button variant="ghost" size="pick" onClick={onDismiss}>
        Dismiss
      </Button>
    </output>
  )
}

function isWebview(element: HTMLElement | null): element is WebviewTag {
  return element?.tagName === 'WEBVIEW'
}
