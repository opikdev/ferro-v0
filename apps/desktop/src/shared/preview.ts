/** Each project's previews keep their own cookies and storage, kept across launches. */
export const PREVIEW_PARTITION = /^persist:ferro-preview-[\w-]+$/

export function previewPartition(project: string): string {
  return `persist:ferro-preview-${project.replace(/[^\w-]/g, '_')}`
}

/** The hosts a dev server is reached on, which a typed address reaches over plain http. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** The page a Browser card starts on before it has an address. */
export const BLANK_PAGE = 'about:blank'

/** Whether the Browser may show `url`: a web page, over http or https. */
export function isWebAddress(url: string): boolean {
  const parsed = URL.parse(url)
  return parsed !== null && (parsed.protocol === 'http:' || parsed.protocol === 'https:')
}

/**
 * Reads what the user typed in the address field, as the page to show. A path goes to the
 * current site, a bare `localhost:3000` gets `http://` and `example.com` gets `https://`.
 */
export function readAddress(typed: string, current: string | null): string | null {
  const text = typed.trim()
  if (text === '') return null
  if (text.startsWith('/')) {
    const base = current === null || !isWebAddress(current) ? null : URL.parse(current)
    return base === null ? null : new URL(text, base.origin).toString()
  }
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text)
  const host = URL.parse(`http://${text}`)?.hostname ?? ''
  const withScheme = hasScheme ? text : `${LOCAL_HOSTS.has(host) ? 'http' : 'https'}://${text}`
  const url = URL.parse(withScheme)
  if (url === null || !isWebAddress(url.toString())) return null
  if (!url.hostname.includes('.') && !LOCAL_HOSTS.has(url.hostname)) return null
  return url.toString()
}

/** The address as the field shows it: `localhost:5173/login`, without the scheme; blank is empty. */
export function shownAddress(url: string): string {
  if (url === BLANK_PAGE) return ''
  const parsed = URL.parse(url)
  if (parsed === null || !isWebAddress(url)) return url
  return `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}${parsed.hash}`
}
