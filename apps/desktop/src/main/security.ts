import { isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import { app, net, protocol, session, type WebContents } from 'electron'

import { openExternally } from './external'
import { allowWebview, guardPreview } from './preview'

const APP_SCHEME = 'app'
const APP_HOST = 'ferro'
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`

/** The dev server while developing; the bundled renderer served over `app://` once built. */
export function rendererUrl(): string {
  return process.env.ELECTRON_RENDERER_URL ?? APP_ENTRY_URL
}

export function isAppUrl(url: string): boolean {
  return new URL(url).origin === new URL(rendererUrl()).origin
}

/** Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ])
}

/** Serves files from `root` over `app://ferro/`, refusing any path that leaves it. */
export function serveRenderer(root: string): void {
  protocol.handle(APP_SCHEME, (request) => {
    const url = new URL(request.url)
    const file = resolve(root, `.${decodeURIComponent(url.pathname)}`)
    const inside = relative(root, file)
    const escapes = inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)
    if (url.host !== APP_HOST || !inside || escapes) {
      return new Response('Not found', { status: 404 })
    }
    return net.fetch(pathToFileURL(file).toString())
  })
}

/**
 * Denies every permission but the microphone, which dictation needs, and every navigation, new
 * window and webview but Preview's, in every window created later. Preview pages keep their own
 * rules (`guardPreview`).
 */
export function harden(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(
      permission === 'media' &&
        'mediaTypes' in details &&
        (details.mediaTypes ?? []).every((type) => type === 'audio'),
    ),
  )
  session.defaultSession.setPermissionCheckHandler(
    (_contents, permission, _origin, details) =>
      permission === 'media' && details.mediaType === 'audio',
  )

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() === 'webview') return
    contents.on('will-attach-webview', (event, preferences, params) => {
      if (!isAppUrl(contents.getURL()) || !allowWebview(preferences, params)) event.preventDefault()
    })
    contents.on('did-attach-webview', (_attached, guest) => guardPreview(guest, contents))
    contents.on('will-navigate', (event, url) => {
      if (url !== contents.getURL()) event.preventDefault()
    })
    contents.setWindowOpenHandler(({ url }) => {
      openExternally(url)
      return { action: 'deny' }
    })
  })
}

export function isTrustedSender(contents: WebContents, frameUrl: string | undefined): boolean {
  return frameUrl !== undefined && isAppUrl(frameUrl) && !contents.isDestroyed()
}
