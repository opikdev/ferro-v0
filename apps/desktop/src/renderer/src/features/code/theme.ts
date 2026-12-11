import type { ThemeRegistration } from 'shiki/core'

export const THEME_NAME = 'ferro'

/** Code colours from the prototype, so diffs, files and terminals read as one app. */
export const FERRO_THEME: ThemeRegistration = {
  name: THEME_NAME,
  type: 'dark',
  colors: {
    'editor.foreground': '#cfd0ca',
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
      settings: { foreground: '#6c6d68', fontStyle: 'italic' },
    },
    {
      scope: ['keyword', 'storage', 'keyword.control', 'storage.type', 'storage.modifier'],
      settings: { foreground: '#c69df0' },
    },
    {
      scope: ['keyword.operator', 'punctuation'],
      settings: { foreground: '#a2a39d' },
    },
    {
      scope: ['string', 'markup.inline.raw', 'string.quoted', 'string.template'],
      settings: { foreground: '#a5d6a7' },
    },
    {
      scope: ['entity.name.function', 'support.function', 'meta.function-call'],
      settings: { foreground: '#8cc4ee' },
    },
    {
      scope: [
        'entity.name.type',
        'support.type',
        'entity.name.class',
        'entity.other.inherited-class',
      ],
      settings: { foreground: '#e6c07b' },
    },
    {
      scope: ['constant', 'constant.numeric', 'constant.language', 'support.constant'],
      settings: { foreground: '#ecb45f' },
    },
    {
      scope: ['entity.name.tag', 'meta.tag'],
      settings: { foreground: '#ef8d84' },
    },
    {
      scope: ['entity.other.attribute-name', 'support.type.property-name'],
      settings: { foreground: '#8cc4ee' },
    },
    {
      scope: ['markup.heading', 'entity.name.section'],
      settings: { foreground: '#c3ee70', fontStyle: 'bold' },
    },
    { scope: ['markup.bold'], settings: { fontStyle: 'bold' } },
    { scope: ['markup.italic'], settings: { fontStyle: 'italic' } },
  ],
}

/** The same colours for terminals; the background is `--background`, the well they sit in. */
export const TERMINAL_THEME = {
  background: '#0c0c0b',
  foreground: '#cfd0ca',
  cursor: '#c3ee70',
  cursorAccent: '#0c0c0b',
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
