import type { ThemeRegistration } from 'shiki/core'

export const THEME_NAME = 'ferro'

/**
 * Syntax colours, which Shiki and CodeMirror both paint with: mostly the app's warm greys, with
 * its own accents muted so code sits in the app rather than on top of it.
 */
export const SYNTAX = {
  text: '#cfd0ca',
  comment: '#6c6d68',
  keyword: '#a9c47a',
  punctuation: '#8a8b85',
  string: '#d2b88c',
  function: '#ededea',
  type: '#a3bfd1',
  constant: '#d9a77a',
  tag: '#d79b94',
  heading: '#c3ee70',
  invalid: '#ef8d84',
} as const

/** Code colours from the prototype, so diffs, files and terminals read as one app. */
export const FERRO_THEME: ThemeRegistration = {
  name: THEME_NAME,
  type: 'dark',
  colors: {
    'editor.foreground': SYNTAX.text,
    'editor.background': '#0c0c0b',
    // What command output's escape codes map to, the same as the terminal's.
    'terminal.ansiBlack': '#262624',
    'terminal.ansiRed': '#ef8d84',
    'terminal.ansiGreen': '#a5d6a7',
    'terminal.ansiYellow': '#ecb45f',
    'terminal.ansiBlue': '#8cc4ee',
    'terminal.ansiMagenta': '#c69df0',
    'terminal.ansiCyan': '#7fd1c7',
    'terminal.ansiWhite': '#cfd0ca',
    'terminal.ansiBrightBlack': '#6c6d68',
    'terminal.ansiBrightRed': '#f4aba4',
    'terminal.ansiBrightGreen': '#c3ee70',
    'terminal.ansiBrightYellow': '#f2c983',
    'terminal.ansiBrightBlue': '#acd5f3',
    'terminal.ansiBrightMagenta': '#d7b8f5',
    'terminal.ansiBrightCyan': '#a3e0d8',
    'terminal.ansiBrightWhite': '#ededea',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: SYNTAX.comment, fontStyle: 'italic' },
    },
    {
      scope: ['keyword', 'storage', 'keyword.control', 'storage.type', 'storage.modifier'],
      settings: { foreground: SYNTAX.keyword },
    },
    {
      scope: ['keyword.operator', 'punctuation'],
      settings: { foreground: SYNTAX.punctuation },
    },
    {
      scope: ['string', 'markup.inline.raw', 'string.quoted', 'string.template'],
      settings: { foreground: SYNTAX.string },
    },
    {
      scope: ['entity.name.function', 'support.function', 'meta.function-call'],
      settings: { foreground: SYNTAX.function },
    },
    {
      scope: [
        'entity.name.type',
        'support.type',
        'entity.name.class',
        'entity.other.inherited-class',
      ],
      settings: { foreground: SYNTAX.type },
    },
    {
      scope: ['constant', 'constant.numeric', 'constant.language', 'support.constant'],
      settings: { foreground: SYNTAX.constant },
    },
    {
      scope: ['entity.name.tag', 'meta.tag'],
      settings: { foreground: SYNTAX.tag },
    },
    {
      scope: ['entity.other.attribute-name', 'support.type.property-name'],
      settings: { foreground: SYNTAX.function },
    },
    {
      scope: ['markup.heading', 'entity.name.section'],
      settings: { foreground: SYNTAX.heading, fontStyle: 'bold' },
    },
    { scope: ['markup.bold'], settings: { fontStyle: 'bold' } },
    { scope: ['markup.italic'], settings: { fontStyle: 'italic' } },
  ],
}

/** The same colours for terminals; the background is `--card`, which the shell paints on. */
export const TERMINAL_THEME = {
  background: '#151514',
  foreground: '#cfd0ca',
  cursor: '#c3ee70',
  cursorAccent: '#151514',
  selectionBackground: '#3a3a37',
  black: '#262624',
  red: '#ef8d84',
  green: '#a5d6a7',
  yellow: '#ecb45f',
  blue: '#8cc4ee',
  magenta: '#c69df0',
  cyan: '#7fd1c7',
  white: '#cfd0ca',
  brightBlack: '#6c6d68',
  brightRed: '#f4aba4',
  brightGreen: '#c3ee70',
  brightYellow: '#f2c983',
  brightBlue: '#acd5f3',
  brightMagenta: '#d7b8f5',
  brightCyan: '#a3e0d8',
  brightWhite: '#ededea',
} as const
