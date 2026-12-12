/** Every Browser card shares one session, kept across launches: sign in once, for all projects. */
export const BROWSER_PARTITION = 'persist:ferro-browser'

/** The hosts a dev server is reached on, which a typed address reaches over plain http. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]'])
/** An address typed without a scheme: a port, a local host, an IP address, or a dotted name. */
const IP_HOST = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[\da-f:]+\])$/i

export const SEARCH_ENGINES = [
  { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', name: 'Bing', template: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=%s' },
  { id: 'kagi', name: 'Kagi', template: 'https://kagi.com/search?q=%s' },
  { id: 'ecosia', name: 'Ecosia', template: 'https://www.ecosia.org/search?q=%s' },
] as const

export type SearchEngine = (typeof SEARCH_ENGINES)[number]['id']

/** Some networks block other engines, such as DuckDuckGo, by name. */
export const DEFAULT_SEARCH_ENGINE: SearchEngine = 'google'

/** The engine whose results `url` is, if it is a page of results. */
export function searchEngineOf(url: string): (typeof SEARCH_ENGINES)[number] | null {
  return (
    SEARCH_ENGINES.find(({ template }) =>
      url.startsWith(template.slice(0, template.indexOf('%s'))),
    ) ?? null
  )
}

/** The address of `engine`'s results for `query`. */
export function searchUrl(engine: SearchEngine, query: string): string {
  const { template } = SEARCH_ENGINES.find((each) => each.id === engine) ?? SEARCH_ENGINES[0]
  return template.replace('%s', encodeURIComponent(query))
}

/** The page a Browser card starts on before it has an address. */
export const BLANK_PAGE = 'about:blank'

/** Whether the Browser may show `url`: a web page, over http or https. */
export function isWebAddress(url: string): boolean {
  const parsed = URL.parse(url)
  return parsed !== null && (parsed.protocol === 'http:' || parsed.protocol === 'https:')
}

/**
 * Reads what the user typed in the address field, as the page to show. A path goes to the
 * current site; `localhost:3000` gets `http://` and `example.com` gets `https://`; words, or a
 * word that can't be a host, are searched for with `engine`.
 */
export function readAddress(
  typed: string,
  current: string | null,
  engine: SearchEngine,
): string | null {
  const text = typed.trim()
  if (text === '') return null
  if (text.startsWith('/')) {
    const base = current === null || !isWebAddress(current) ? null : URL.parse(current)
    return base === null ? null : new URL(text, base.origin).toString()
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text))
    return isWebAddress(text) ? (URL.parse(text)?.toString() ?? null) : null
  if (/\s/.test(text)) return searchUrl(engine, text)
  const guess = URL.parse(`http://${text}`)
  const host = guess?.hostname ?? ''
  const local = LOCAL_HOSTS.has(host) || host.endsWith('.localhost')
  const isHost =
    guess !== null &&
    (guess.port !== '' || local || IP_HOST.test(host) || /^[^.]+(?:\.[^.]+)+$/.test(host))
  if (!isHost) return searchUrl(engine, text)
  return URL.parse(`${local ? 'http' : 'https'}://${text}`)?.toString() ?? null
}

/** The address as the field shows it: `localhost:5173/login`, without the scheme; blank is empty. */
export function shownAddress(url: string): string {
  if (url === BLANK_PAGE) return ''
  const parsed = URL.parse(url)
  if (parsed === null || !isWebAddress(url)) return url
  return `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}${parsed.hash}`
}
