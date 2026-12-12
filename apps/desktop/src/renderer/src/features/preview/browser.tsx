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
import { goToSetting } from '@/features/settings/store'
import { Quiet } from '@/features/terminals/terminal-parts'

import {
  BLANK_PAGE,
  BROWSER_PARTITION,
  searchEngineOf,
  shownAddress,
} from '../../../../shared/preview'
import type { AddressFieldHandle } from './address-field'
import { DEVICES, fitDevice, RESPONSIVE } from './devices'
import { PageFind } from './page-find'
import { type PageActions, PreviewToolbar } from './preview-toolbar'
import { screenshotToMessage } from './screenshot'
import { usePage } from './use-page'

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
 * A web page in a `<webview>` the main process keeps sandboxed (`main/preview.ts`). It starts
 * on the thread's dev server when there is one, follows it to a new port and keeps its history;
 * any other site can be typed in. Until a page is open it shows `empty`.
 */
export function Browser({
  thread,
  server,
  url,
  empty,
}: {
  thread: Thread
  server: Terminal | null
  /** The dev server's address, once it has printed one. */
  url: string | null
  empty: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLElement>(null)
  const address = useRef<AddressFieldHandle>(null)
  const [page, setPage] = useState<WebviewTag | null>(null)
  const state = usePage(page)
  // The first address only: later ones go through loadURL, so a render never reloads the page.
  const [firstUrl] = useState(url ?? BLANK_PAGE)
  const [device, setDevice] = useState(RESPONSIVE)
  const [rotated, setRotated] = useState(false)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [finding, setFinding] = useState(false)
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

  const blank = state.url === null || state.url === BLANK_PAGE
  const serverOrigin = url === null ? null : (URL.parse(url)?.origin ?? null)
  const onServer = (href: string) => URL.parse(href)?.origin === serverOrigin

  // A blank page opens the server once it has an address; a page on the server follows it to
  // another port, keeping its path.
  const followServer = useEffectEvent((before: string | null) => {
    if (!page || url === null) return
    setRetries(0)
    if (blank) {
      void page.loadURL(url)
      return
    }
    const shown = URL.parse(state.url ?? '')
    const old = URL.parse(before ?? '')
    if (!shown || !old || shown.origin !== old.origin) return
    void page.loadURL(new URL(`${shown.pathname}${shown.search}${shown.hash}`, url).toString())
    setFlash(true)
    setTimeout(() => setFlash(false), FLASH_MS)
  })
  const lastServer = useRef(url)
  useEffect(() => {
    if (!ready) return
    const before = lastServer.current
    lastServer.current = url
    if (before !== url) followServer(before)
  }, [url, ready])

  const failed = state.failure?.code
  const failedOnServer = state.failure !== null && onServer(state.failure.url)
  useEffect(() => {
    if (failed !== REFUSED || !failedOnServer || retries >= RETRIES) return undefined
    const retry = setTimeout(() => {
      setRetries((count) => count + 1)
      page?.reload()
    }, RETRY_MS)
    return () => clearTimeout(retry)
  }, [failed, failedOnServer, retries, page])

  const actions: PageActions = {
    back: () => page?.goBack(),
    forward: () => page?.goForward(),
    reload: () => {
      setRetries(0)
      page?.reload()
    },
    stop: () => page?.stop(),
    hardReload: () => page?.reloadIgnoringCache(),
    go: (to: string) => {
      setRetries(0)
      void page?.loadURL(to)
    },
    focusPage: () => page?.focus(),
    openInBrowser: () => {
      if (!blank && state.url !== null) window.open(state.url)
    },
    copyAddress: () => {
      if (!blank && state.url !== null) void window.ferro.copyText(state.url)
    },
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

  const starting = state.failure?.code === REFUSED && failedOnServer && retries < RETRIES
  const unreachable = state.failure && !starting ? state.failure : null

  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-background ring-1 ring-border">
        <PreviewToolbar
          page={state}
          blank={blank}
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
        <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
          <ResizablePanel id="page" minSize={PANEL_MIN} className="flex min-h-0 flex-col">
            <section
              ref={stage}
              aria-label={blank ? 'Browser' : `Browser showing ${shownAddress(state.url ?? '')}`}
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
                partition={BROWSER_PARTITION}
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
                <Unreachable
                  url={unreachable.url}
                  onServer={failedOnServer}
                  reload={actions.reload}
                />
              )}
              {blank && !state.failure && !state.gone && <Overlay>{empty}</Overlay>}
              {starting && state.failure && (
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
function DevtoolsPanel({ onReady }: { onReady: (panel: number) => void }) {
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
      partition={BROWSER_PARTITION}
      className="h-full w-full bg-card"
    />
  )
}

/**
 * The page didn't load. On the dev server it may have stopped or moved; a page of search results
 * may be one the network blocks, so another engine is a click away.
 */
function Unreachable({
  url,
  onServer,
  reload,
}: {
  url: string
  onServer: boolean
  reload: () => void
}) {
  const engine = searchEngineOf(url)
  const host = URL.parse(url)?.host ?? url
  return (
    <Overlay>
      <Quiet
        icon={WifiDisconnected02Icon}
        title={engine ? `Couldn’t load results from ${engine.name}` : `Couldn’t reach ${host}`}
        hint={
          engine
            ? 'Your network may block it. Another search engine may work.'
            : onServer
              ? 'The server may have stopped or moved to another port.'
              : 'Check the address and your connection.'
        }
      >
        <Button variant="secondary" onClick={reload}>
          Reload
        </Button>
        {engine && (
          <Button variant="secondary" onClick={() => goToSetting('browser', 'search-engine')}>
            Change search engine
          </Button>
        )}
        {onServer && (
          <Button variant="secondary" onClick={() => useLayout.getState().show('devServer')}>
            Show the dev server
          </Button>
        )}
      </Quiet>
    </Overlay>
  )
}

/** React drops `true` for an attribute it doesn't know, and the webview only checks it is set. */
const POPUPS: Record<string, string> = { allowpopups: '' }

/** Covers the page with a message, keeping the page under it for a reload. */
function Overlay({ children }: { children: ReactNode }) {
  return <div className="absolute inset-0 z-10 flex bg-card">{children}</div>
}

function isWebview(element: HTMLElement | null): element is WebviewTag {
  return element?.tagName === 'WEBVIEW'
}
