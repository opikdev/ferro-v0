import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

import { SYNTAX } from './theme'

/** Lezer's tags in the colours Shiki gives the same code, so files read like diffs and replies. */
const syntaxStyle = HighlightStyle.define([
  { tag: [tags.comment, tags.docComment], color: SYNTAX.comment, fontStyle: 'italic' },
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.operatorKeyword,
      tags.modifier,
      tags.self,
    ],
    color: SYNTAX.keyword,
  },
  {
    tag: [tags.operator, tags.punctuation, tags.bracket, tags.separator, tags.derefOperator],
    color: SYNTAX.punctuation,
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.regexp, tags.character, tags.monospace],
    color: SYNTAX.string,
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.definition(tags.variableName)),
      tags.function(tags.propertyName),
      tags.macroName,
    ],
    color: SYNTAX.function,
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace, tags.definition(tags.typeName)],
    color: SYNTAX.type,
  },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom, tags.constant(tags.variableName)],
    color: SYNTAX.constant,
  },
  { tag: [tags.tagName, tags.angleBracket], color: SYNTAX.tag },
  { tag: [tags.attributeName, tags.propertyName, tags.labelName], color: SYNTAX.function },
  { tag: tags.heading, color: SYNTAX.heading, fontWeight: 'bold' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: SYNTAX.function, textDecoration: 'underline' },
  { tag: tags.invalid, color: SYNTAX.invalid },
])

const TINT = (token: string, percent: number) =>
  `color-mix(in oklab, var(${token}) ${percent}%, transparent)`

/** The editor's chrome on the app's tokens: the well's background, faint numbers, a lime caret. */
const chrome = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: SYNTAX.text,
      backgroundColor: 'transparent',
      fontSize: '12px',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono)',
      lineHeight: '19px',
      letterSpacing: 'normal',
    },
    '.cm-content': {
      padding: '8px 0',
      caretColor: 'var(--primary)',
      userSelect: 'text',
    },
    '.cm-line': { padding: '0 16px 0 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--primary)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
      { backgroundColor: 'var(--selected)' },
    '.cm-selectionMatch': { backgroundColor: TINT('--foreground', 8) },
    '.cm-gutters': {
      backgroundColor: 'var(--background)',
      color: 'var(--faint)',
      border: 'none',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 12px 0 8px',
      cursor: 'pointer',
      userSelect: 'none',
    },
    '.cm-lineNumbers .cm-gutterElement:hover': { color: 'var(--muted-foreground)' },
    '.cm-line.cm-picked, .cm-gutterElement.cm-picked': { backgroundColor: TINT('--primary', 9) },
    '.cm-lineNumbers .cm-gutterElement.cm-picked': { color: 'var(--primary)' },
    '.cm-searchMatch': { backgroundColor: TINT('--attention', 28) },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: TINT('--attention', 70) },
    '.cm-searchMatch-selected, .cm-searchMatch-selected *': { color: 'var(--background)' },
    '.cm-panels': { backgroundColor: 'transparent', color: 'inherit' },
    '.cm-panels.cm-panels-top': { borderBottom: 'none' },
    '.cm-tooltip': { border: 'none', backgroundColor: 'transparent' },
  },
  { dark: true },
)

/** The code viewer's look, from the same palette as the rest of the app's code. */
export const codeTheme: Extension = [chrome, syntaxHighlighting(syntaxStyle)]
