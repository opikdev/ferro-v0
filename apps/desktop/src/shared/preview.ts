/** Each project's previews keep their own cookies and storage, kept across launches. */
export const PREVIEW_PARTITION = /^persist:ferro-preview-[\w-]+$/

export function previewPartition(project: string): string {
  return `persist:ferro-preview-${project.replace(/[^\w-]/g, '_')}`
}

/** The hosts a dev server is reached on. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Whether Preview may show `url`: a page on this Mac, over http or https. */
export function isLocalAddress(url: string): boolean {
  const parsed = URL.parse(url)
  return (
    parsed !== null &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    LOCAL_HOSTS.has(parsed.hostname)
  )
}

/** What a typed address leads to: a page to show, one to offer the browser, or nothing. */
export type Address = { show: string } | { elsewhere: string } | null

/**
 * Reads what the user typed in Preview's address field. A path goes to the current server, a
 * bare `localhost:3000` gets `http://`, and a site elsewhere is for the browser.
 */
export function readAddress(typed: string, current: string | null): Address {
  const text = typed.trim()
  if (text === '') return null
  if (text.startsWith('/')) {
    const base = current === null ? null : URL.parse(current)
    return base === null ? null : { show: new URL(text, base.origin).toString() }
  }
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`
  const url = URL.parse(withScheme)
  if (url === null || (!url.hostname.includes('.') && !LOCAL_HOSTS.has(url.hostname))) return null
  if (isLocalAddress(url.toString())) return { show: url.toString() }
  return url.protocol === 'http:' || url.protocol === 'https:'
    ? { elsewhere: url.toString() }
    : null
}

/** The address as the field shows it: `localhost:5173/login`, without `http://`. */
export function shownAddress(url: string): string {
  const parsed = URL.parse(url)
  if (parsed === null) return url
  const rest = `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}${parsed.hash}`
  return parsed.protocol === 'http:' ? rest : `${parsed.protocol}//${rest}`
}
