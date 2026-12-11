import type { WebviewTag } from 'electron'
import { useEffect, useState } from 'react'

/** Chromium's code for a load the page itself cancelled, such as a quick second navigation. */
const ABORTED = -3
/** Chromium's code for a load Ferro refused because the address isn't local. */
export const BLOCKED = -20

export interface PageState {
  /** The page's web contents id, once the page is ready; main checks it is this window's. */
  guest: number | null
  url: string | null
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** Why the last page didn't load, such as a refused connection. */
  failure: { code: number; url: string; description: string } | null
  /** The page's process died, so it shows nothing until a reload. */
  gone: boolean
}

const EMPTY: PageState = {
  guest: null,
  url: null,
  title: '',
  loading: true,
  canGoBack: false,
  canGoForward: false,
  failure: null,
  gone: false,
}

/** Follows a Preview `<webview>`: where it is, whether it loads, and how it failed. */
export function usePage(page: WebviewTag | null): PageState {
  const [state, setState] = useState(EMPTY)

  useEffect(() => {
    if (!page) return undefined
    let ready = false
    const update = (change: Partial<PageState>) => {
      const history = ready
        ? { canGoBack: page.canGoBack(), canGoForward: page.canGoForward() }
        : {}
      setState((before) => ({ ...before, ...history, ...change }))
    }
    const listeners: [string, (event: Event) => void][] = [
      [
        'dom-ready',
        () => {
          ready = true
          update({ guest: page.getWebContentsId(), url: page.getURL() })
        },
      ],
      ['did-start-loading', () => update({ loading: true })],
      ['did-stop-loading', () => update({ loading: false })],
      [
        'did-navigate',
        (event) => {
          if (isNavigation(event)) update({ url: event.url, failure: null, gone: false })
        },
      ],
      [
        'did-navigate-in-page',
        (event) => {
          if (isNavigation(event) && event.isMainFrame) update({ url: event.url })
        },
      ],
      [
        'did-fail-load',
        (event) => {
          if (!isFailure(event) || !event.isMainFrame || event.errorCode === ABORTED) return
          update({
            loading: false,
            failure: {
              code: event.errorCode,
              url: event.validatedURL,
              description: event.errorDescription,
            },
          })
        },
      ],
      [
        'page-title-updated',
        (event) => {
          if ('title' in event && typeof event.title === 'string') update({ title: event.title })
        },
      ],
      ['render-process-gone', () => update({ gone: true, loading: false })],
    ]
    for (const [name, listener] of listeners) page.addEventListener(name, listener)
    return () => {
      for (const [name, listener] of listeners) page.removeEventListener(name, listener)
      setState(EMPTY)
    }
  }, [page])

  return state
}

function isNavigation(event: Event): event is Event & { url: string; isMainFrame?: boolean } {
  return 'url' in event && typeof event.url === 'string'
}

function isFailure(event: Event): event is Event & {
  errorCode: number
  errorDescription: string
  validatedURL: string
  isMainFrame: boolean
} {
  return 'errorCode' in event && typeof event.errorCode === 'number'
}
