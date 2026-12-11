import { defaultKeymap } from '@codemirror/commands'
import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search'
import { Compartment, EditorState } from '@codemirror/state'
import { drawSelection, EditorView, keymap } from '@codemirror/view'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/button'
import { codeTheme } from '@/features/code/codemirror-theme'
import { cn } from '@/lib/utils'

import { FindBar } from './find-bar'
import { pickedLines, picking, setPicked, textOf } from './picked-lines'
import type { Lines } from './store'

interface CodeViewProps {
  path: string
  text: string
  wrap: boolean
  lines: Lines | null
  onPick: (lines: Lines | null) => void
  /** Who "Ask" sends the picked lines to, such as "Claude". */
  agent: string
  onAsk: (lines: Lines, code: string) => void
  className?: string
}

/** Opens find in the file whose code has focus; `false` when no code has it. */
export function findInFocusedCode(): boolean {
  const editor = document.activeElement?.closest<HTMLElement>('.cm-editor')
  const view = editor && EditorView.findFromDOM(editor)
  if (!view) return false
  openSearchPanel(view)
  return true
}

/** The changes that turn `before` into `after`, as one replacement of what differs between them. */
export function difference(before: string, after: string) {
  let from = 0
  while (from < before.length && from < after.length && before[from] === after[from]) from += 1
  let to = before.length
  let end = after.length
  while (to > from && end > from && before[to - 1] === after[end - 1]) {
    to -= 1
    end -= 1
  }
  return { from, to, insert: after.slice(from, end) }
}

/**
 * A text file in a read-only CodeMirror: highlighted by language, searchable with ⌘F, and with
 * lines to pick and ask the agent about. New text from the agent keeps the scroll and the pick.
 */
export function CodeView({
  path,
  text,
  wrap,
  lines,
  onPick,
  agent,
  onAsk,
  className,
}: CodeViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const [bar] = useState(() => document.createElement('div'))
  const [view, setView] = useState<EditorView | null>(null)
  const [find, setFind] = useState<{ dom: HTMLElement; state: EditorState } | null>(null)
  const latestPick = useRef(onPick)
  const wrapping = useRef(new Compartment())
  const language = useRef(new Compartment())
  // What the editor shows, so a pick the user just made isn't sent back to it.
  const shown = useRef<Lines | null>(null)
  // The editor lives as long as the file is open; later text and wrap reach it in effects below.
  const initial = useRef({ text, wrap, name: path.split('/').at(-1) ?? path })

  useLayoutEffect(() => {
    latestPick.current = onPick
  })

  useLayoutEffect(() => {
    const parent = host.current
    if (!parent) return undefined
    const created = new EditorView({
      parent,
      state: EditorState.create({
        doc: initial.current.text,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.contentAttributes.of({ 'aria-label': initial.current.name }),
          drawSelection(),
          highlightSelectionMatches(),
          search({
            top: true,
            scrollToMatch: (range) => EditorView.scrollIntoView(range, { y: 'center' }),
            createPanel: () => {
              const dom = document.createElement('div')
              return {
                dom,
                top: true,
                mount: () => setFind({ dom, state: created.state }),
                update: (update) => setFind({ dom, state: update.state }),
                destroy: () => setFind(null),
              }
            },
          }),
          keymap.of([...searchKeymap, ...defaultKeymap]),
          picking({
            bar,
            onPick: (picked) => {
              shown.current = picked
              latestPick.current(picked)
            },
          }),
          wrapping.current.of(initial.current.wrap ? EditorView.lineWrapping : []),
          language.current.of([]),
          codeTheme,
        ],
      }),
    })
    setView(created)
    return () => {
      created.destroy()
      setView(null)
    }
  }, [bar])

  useEffect(() => {
    if (!view) return
    const before = view.state.doc.toString()
    if (before !== text) view.dispatch({ changes: difference(before, text) })
  }, [view, text])

  useEffect(() => {
    view?.dispatch({ effects: wrapping.current.reconfigure(wrap ? EditorView.lineWrapping : []) })
  }, [view, wrap])

  useEffect(() => {
    if (!view) return undefined
    let current = true
    const found = LanguageDescription.matchFilename(languages, path.split('/').at(-1) ?? path)
    void (async () => {
      const support = await found?.load()
      if (support && current) view.dispatch({ effects: language.current.reconfigure(support) })
    })()
    return () => {
      current = false
    }
  }, [view, path])

  const start = lines?.start
  const end = lines?.end
  // A pick from elsewhere, such as a link to `file.ts:42`, is shown and scrolled to; one the user
  // just made in the editor stays where it is.
  useEffect(() => {
    if (!view) return
    const next = start !== undefined && end !== undefined ? { start, end } : null
    const fromEditor = shown.current?.start === next?.start && shown.current?.end === next?.end
    shown.current = next
    const current = pickedLines(view.state)
    if (current?.start === next?.start && current?.end === next?.end) return
    if (next && next.end > view.state.doc.lines) return
    const scroll =
      next && !fromEditor
        ? [EditorView.scrollIntoView(view.state.doc.line(next.start).from, { y: 'center' })]
        : []
    view.dispatch({ effects: [setPicked.of(next), ...scroll] })
  }, [view, start, end])

  const picked = (run: (code: string) => void) => () => {
    if (view && lines && lines.end <= view.state.doc.lines) run(textOf(view.state, lines))
  }
  return (
    <div ref={host} className={cn('relative min-h-0', className)}>
      {view && find && createPortal(<FindBar view={view} state={find.state} />, find.dom)}
      {lines &&
        createPortal(
          <div
            role="toolbar"
            aria-label={
              lines.start === lines.end
                ? `Line ${lines.start}`
                : `Lines ${lines.start} to ${lines.end}`
            }
            className="flex gap-1 rounded-lg bg-popover p-1 font-sans shadow-lg ring-1 ring-border"
          >
            <Button size="pick" onClick={picked((code) => onAsk(lines, code))}>
              Ask {agent}
            </Button>
            <Button
              size="pick"
              variant="ghost"
              onClick={picked((code) => void window.ferro.copyText(code))}
            >
              Copy
            </Button>
          </div>,
          bar,
        )}
    </div>
  )
}
