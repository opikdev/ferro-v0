import type { ThemeRegistration } from 'shiki/core'

export const THEME_NAME = 'ferro'

/** Code colours from the prototype, so diffs, files and terminals read as one app. */
export const FERRO_THEME: ThemeRegistration = {
  name: THEME_NAME,
  type: 'dark',
  colors: { 'editor.foreground': '#cfd0ca', 'editor.background': '#0c0c0b' },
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
