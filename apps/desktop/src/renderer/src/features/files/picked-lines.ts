import {
  type EditorState,
  type Extension,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutterLineClass,
  keymap,
  lineNumbers,
  showTooltip,
  type Tooltip,
} from '@codemirror/view'

import type { Lines } from './store'

const BAR_GAP_PX = 4

/** Sets the picked lines; the store owns them, the editor mirrors them. */
export const setPicked = StateEffect.define<Lines | null>()

const pickedField = StateField.define<Lines | null>({
  create: () => null,
  update(value, transaction) {
    let next = value
    for (const effect of transaction.effects) if (effect.is(setPicked)) next = effect.value
    if (!next || !transaction.docChanged) return next
    // New text can be shorter than the pick.
    const last = transaction.state.doc.lines
    if (next.start > last) return null
    return next.end > last ? { start: next.start, end: last } : next
  },
})

export function pickedLines(state: EditorState): Lines | null {
  return state.field(pickedField)
}

/** The text of `lines`, as the bar copies it and Ask sends it. */
export function textOf(state: EditorState, lines: Lines): string {
  return state.doc.sliceString(state.doc.line(lines.start).from, state.doc.line(lines.end).to)
}

const pickedLine = Decoration.line({ class: 'cm-picked' })

class PickedNumber extends GutterMarker {
  override elementClass = 'cm-picked'
}
const pickedNumber = new PickedNumber()

function lineStarts(state: EditorState): number[] {
  const lines = state.field(pickedField)
  if (!lines) return []
  return Array.from(
    { length: lines.end - lines.start + 1 },
    (_, index) => state.doc.line(lines.start + index).from,
  )
}

const tint = EditorView.decorations.compute([pickedField], (state) => {
  const builder = new RangeSetBuilder<Decoration>()
  for (const from of lineStarts(state)) builder.add(from, from, pickedLine)
  return builder.finish()
})

const numbers = gutterLineClass.compute([pickedField], (state) => {
  const builder = new RangeSetBuilder<GutterMarker>()
  for (const from of lineStarts(state)) builder.add(from, from, pickedNumber)
  return builder.finish()
})

/** The lines a selection covers, leaving out a last line it only touches at the start. */
export function selectedLines(state: EditorState): Lines | null {
  const { from, to, empty } = state.selection.main
  if (empty) return null
  const start = state.doc.lineAt(from)
  const end = state.doc.lineAt(to)
  const last = end.from === to && end.number > start.number ? end.number - 1 : end.number
  return { start: start.number, end: last }
}

function lineAtY(view: EditorView, y: number): number {
  return view.state.doc.lineAt(view.lineBlockAtHeight(y - view.documentTop).from).number
}

interface PickingOptions {
  /** The bar's element, which React renders into. */
  bar: HTMLElement
  /** Reports each pick the user makes, `null` when they clear it. */
  onPick: (lines: Lines | null) => void
}

/**
 * Picking lines to ask about: a click on a number picks its line, shift-click or a drag picks a
 * range, and a text selection picks the lines it covers. The bar hangs under the last one.
 */
export function picking({ bar, onPick }: PickingOptions): Extension {
  let anchor: number | null = null
  const pick = (view: EditorView, lines: Lines | null) => {
    view.dispatch({ effects: setPicked.of(lines) })
    onPick(lines)
  }
  return [
    pickedField,
    tint,
    numbers,
    lineNumbers({
      domEventHandlers: {
        mousedown(view, block, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) return false
          const line = view.state.doc.lineAt(block.from).number
          const picked = view.state.field(pickedField)
          if (!(event.shiftKey && picked && anchor !== null)) anchor = line
          const from = anchor
          pick(view, { start: Math.min(from, line), end: Math.max(from, line) })
          view.focus()
          const move = (moved: MouseEvent) => {
            const over = lineAtY(view, moved.clientY)
            pick(view, { start: Math.min(from, over), end: Math.max(from, over) })
          }
          const stop = () => {
            window.removeEventListener('mousemove', move)
            window.removeEventListener('mouseup', stop)
          }
          window.addEventListener('mousemove', move)
          window.addEventListener('mouseup', stop)
          return true
        },
      },
    }),
    EditorView.updateListener.of((update) => {
      const byUser = update.transactions.some(
        (transaction) =>
          transaction.isUserEvent('select') && !transaction.isUserEvent('select.search'),
      )
      if (!update.selectionSet || !byUser) return
      const lines = selectedLines(update.state)
      if (lines) {
        anchor = lines.start
        onPick(lines)
      }
    }),
    keymap.of([
      {
        key: 'Escape',
        run(view) {
          if (!view.state.field(pickedField)) return false
          view.dispatch({ selection: { anchor: view.state.selection.main.head } })
          pick(view, null)
          return true
        },
      },
    ]),
    showTooltip.compute([pickedField], (state): Tooltip | null => {
      const lines = state.field(pickedField)
      if (!lines) return null
      return {
        pos: state.doc.line(lines.end).from,
        above: false,
        strictSide: true,
        // A wrapper of its own: the tooltip it replaces is removed after this one is made.
        create: () => {
          const dom = document.createElement('div')
          dom.append(bar)
          return { dom, offset: { x: 0, y: BAR_GAP_PX } }
        },
      }
    }),
  ]
}
