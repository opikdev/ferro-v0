import { createHighlighterCore, type HighlighterCore, type ThemedToken } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { bundledLanguagesInfo } from 'shiki/langs'

import { FERRO_THEME, THEME_NAME } from './theme'

/** Past this, highlighting costs more than it helps. */
const MAX_HIGHLIGHT_CHARS = 400_000

/** Files git and editors know by name rather than by extension. */
const LANGUAGE_BY_NAME: Readonly<Record<string, string>> = {
  dockerfile: 'dockerfile',
  makefile: 'make',
  justfile: 'just',
  '.gitignore': 'ignore',
  '.env': 'dotenv',
}

const languageByAlias = new Map(
  bundledLanguagesInfo.flatMap((info) =>
    [info.id, ...(info.aliases ?? [])].map((alias) => [alias, info] as const),
  ),
)

let highlighter: Promise<HighlighterCore> | undefined

function load(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [FERRO_THEME],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
  return highlighter
}

/** The language a file is written in, from its name, if Shiki knows it. */
export function languageOf(path: string): string | undefined {
  const name = (path.split('/').at(-1) ?? '').toLowerCase()
  const byName = LANGUAGE_BY_NAME[name]
  if (byName) return byName
  const dot = name.lastIndexOf('.')
  if (dot < 0) return undefined
  return languageByAlias.get(name.slice(dot + 1))?.id
}

/** Each line of `code` as coloured tokens, or `null` when the language is unknown. */
export async function highlight(code: string, path: string): Promise<ThemedToken[][] | null> {
  const id = languageOf(path)
  const info = id && languageByAlias.get(id)
  if (!info || code.length > MAX_HIGHLIGHT_CHARS) return null
  const core = await load()
  if (!core.getLoadedLanguages().includes(info.id)) {
    await core.loadLanguage(info.import)
  }
  return core.codeToTokensBase(code, { lang: info.id, theme: THEME_NAME })
}
