import { shell } from 'electron'

/** The hosts a dev server is reached on, which may use plain http. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Only web links leave the app, and only to the default browser. */
export function openExternally(url: string): void {
  const link = new URL(url)
  const web =
    link.protocol === 'https:' || (link.protocol === 'http:' && LOOPBACK_HOSTS.has(link.hostname))
  if (!web) return
  shell.openExternal(url).catch((error: unknown) => {
    console.error(`could not open ${url}:`, error)
  })
}
