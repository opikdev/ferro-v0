import '@xterm/xterm/css/xterm.css'
import type { Terminal, TerminalOutput, Thread } from '@ferro/protocol'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal as XTerm } from '@xterm/xterm'
import { type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { TERMINAL_THEME } from '@/features/code/theme'
import { revealFile } from '@/features/files/store'

import { askAboutOutput } from './ask'
import { fileLinks } from './file-links'
import { inputWriter } from './input-writer'
import { openUrl } from './open-url'
import { isEnded } from './store'
import { MAX_MATCHES, TerminalSearch } from './terminal-search'

const FONT_FAMILY = "'Geist Mono Variable', ui-monospace, monospace"
const FONT_SIZE = 12
const SCROLLBACK_LINES = 10_000
const HIDE_CURSOR = '\u001b[?25l'
/** The Ask toolbar's height, so it can sit just above the selection. */
const TOOLBAR_HEIGHT = 34
const TOOLBAR_WIDTH = 64

/** What a terminal's card asks of its screen. */
export interface TerminalScreenHandle {
  /** Clears what's on screen; the daemon keeps its copy for the next card that opens. */
  clear: () => void
  /** Every line the screen holds, as text. */
  text: () => string
  find: () => void
  focus: () => void
}

interface Picked {
  text: string
  /** Where the Ask button goes, in pixels from the screen's top left. */
  top: number
  left: number
}

/** A live view of a terminal ferrod runs: what it printed before, then what it prints now. */
export function TerminalScreen({
  thread,
  terminal,
  handle,
}: {
  /** The thread it runs for; a setup step has none, so its links open in the browser. */
  thread?: Thread
  terminal: Terminal
  handle?: Ref<TerminalScreenHandle>
}) {
  const host = useRef<HTMLDivElement>(null)
  const xterm = useRef<XTerm | null>(null)
  const [search, setSearch] = useState<SearchAddon | null>(null)
  const [finding, setFinding] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const id = terminal.id
  const threadId = thread?.id ?? null
  const worktree = thread?.worktree.path ?? null

  const ended = isEnded(terminal)
  const showEnded = useEffectEvent(() => showEndedOn(xterm.current, ended))

  useImperativeHandle(handle, () => ({
    clear: () => xterm.current?.clear(),
    text: () => allText(xterm.current),
    find: () => setFinding(true),
    focus: () => xterm.current?.focus(),
  }))

  useEffect(() => {
    const element = host.current
    if (!element) return
    let disposed = false
    const cleanups: (() => void)[] = []

    const start = async () => {
      // xterm measures the font once, so it has to be loaded first.
      await document.fonts.load(`${FONT_SIZE}px 'Geist Mono Variable'`)
      if (disposed) return
      const screen = new XTerm({
        fontFamily: FONT_FAMILY,
        fontSize: FONT_SIZE,
        lineHeight: 1.25,
        theme: TERMINAL_THEME,
        scrollback: SCROLLBACK_LINES,
        cursorBlink: true,
        // Search marks its matches with decorations, which are still a proposed API.
        allowProposedApi: true,
        macOptionIsMeta: true,
      })
      xterm.current = screen
      const fit = new FitAddon()
      screen.loadAddon(fit)
      const finder = new SearchAddon({ highlightLimit: MAX_MATCHES })
      screen.loadAddon(finder)
      setSearch(finder)
      // ⌘-click opens, as in VS Code and Warp, so a plain click can still select.
      screen.loadAddon(
        new WebLinksAddon((event, uri) => {
          // A sign-in prints its address to be clicked; nothing else here wants the click.
          if (threadId === null) window.open(uri)
          else if (event.metaKey) openUrl(threadId, uri)
        }),
      )
      const links = screen.registerLinkProvider({
        provideLinks: (row, callback) => {
          const line = screen.buffer.active.getLine(row - 1)?.translateToString(true) ?? ''
          const found = threadId === null || worktree === null ? [] : fileLinks(line, worktree)
          callback(
            found.length === 0
              ? undefined
              : found.map((link) => ({
                  range: { start: { x: link.start + 1, y: row }, end: { x: link.end, y: row } },
                  text: line.slice(link.start, link.end),
                  decorations: { pointerCursor: true, underline: true },
                  activate: (event) => {
                    if (event.metaKey && threadId !== null)
                      revealFile(threadId, link.path, link.line)
                  },
                })),
          )
        },
      })
      screen.open(element)
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      screen.loadAddon(webgl)
      fit.fit()
      screen.attachCustomKeyEventHandler((event) => {
        // ⌘K clears, as in Terminal and iTerm; the window leaves it to a focused terminal.
        if (event.type === 'keydown' && event.metaKey && event.key === 'k') {
          screen.clear()
          return false
        }
        return true
      })

      const report = (error: unknown) => console.error(`terminal ${id}:`, error)
      let end: number | null = null
      const early: TerminalOutput[] = []
      const stopNotices = window.ferro.onNotice((notice) => {
        if (notice.method !== 'terminal.output' || notice.params.terminal !== id) return
        if (end === null) early.push(notice.params)
        else if (notice.params.offset >= end) screen.write(notice.params.data)
      })
      window.ferro
        .request('terminal.scrollback', { terminal: id })
        .then((scrollback) => {
          screen.write(scrollback.data)
          end = scrollback.end
          for (const chunk of early) if (chunk.offset >= scrollback.end) screen.write(chunk.data)
          showEnded()
          return undefined
        })
        .catch(report)

      const write = inputWriter(
        (data) => window.ferro.request('terminal.write', { terminal: id, data }),
        report,
      )
      const input = screen.onData(write)
      const resize = screen.onResize((size) => {
        window.ferro.request('terminal.resize', { terminal: id, size }).catch(report)
      })
      // Another card may have sized the terminal; this one takes it over.
      window.ferro
        .request('terminal.resize', {
          terminal: id,
          size: { cols: screen.cols, rows: screen.rows },
        })
        .catch(report)
      const place = () => setPicked(pickedAt(screen, element))
      const selection = screen.onSelectionChange(place)
      const scroll = screen.onScroll(place)
      const observer = new ResizeObserver(() => fit.fit())
      observer.observe(element)
      screen.focus()

      cleanups.push(() => {
        observer.disconnect()
        selection.dispose()
        scroll.dispose()
        links.dispose()
        input.dispose()
        resize.dispose()
        stopNotices()
        screen.dispose()
        xterm.current = null
        setSearch(null)
      })
    }

    void start()
    return () => {
      disposed = true
      for (const cleanup of cleanups) cleanup()
    }
  }, [id, threadId, worktree])

  useEffect(() => showEndedOn(xterm.current, ended), [ended])

  // A setup step has no thread to ask in.
  const canAsk = threadId !== null
  const ask = (text: string) => {
    if (threadId === null) return
    xterm.current?.clearSelection()
    askAboutOutput(threadId, 'From the terminal:', text)
  }
  const closeFind = () => {
    setFinding(false)
    // Find marks the current match by selecting it, which isn't the user's selection.
    xterm.current?.clearSelection()
    xterm.current?.focus()
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col" />}
      >
        {finding && search && <TerminalSearch search={search} onClose={closeFind} />}
        <div ref={host} className="min-h-0 flex-1 overflow-hidden px-3 py-0.5" />
        {picked && !finding && canAsk && (
          <div
            role="toolbar"
            aria-label="Selected output"
            style={{ top: picked.top, left: picked.left }}
            className="absolute z-10 flex rounded-lg bg-popover p-1 font-sans shadow-lg ring-1 ring-border"
          >
            <Button size="pick" onClick={() => ask(picked.text)}>
              Ask
            </Button>
          </div>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {picked && (
          <>
            <DropdownMenuItem onClick={() => void window.ferro.copyText(picked.text)}>
              Copy
              <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
            </DropdownMenuItem>
            {canAsk && (
              <DropdownMenuItem onClick={() => ask(picked.text)}>Ask about it</DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => xterm.current?.selectAll()}>Select all</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setFinding(true)}>
          Find
          <DropdownMenuShortcut>⌘F</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => xterm.current?.clear()}>
          Clear
          <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
        </DropdownMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function showEndedOn(screen: XTerm | null, ended: boolean): void {
  if (!screen) return
  screen.options.disableStdin = ended
  // A finished program takes no input, so no cursor waits for any.
  if (ended) screen.write(HIDE_CURSOR)
}

/** The selection and where its Ask button goes: above its first row, at its start. */
function pickedAt(screen: XTerm, element: HTMLElement): Picked | null {
  const text = screen.getSelection()
  const range = screen.getSelectionPosition()
  const drawn = element.querySelector('.xterm-screen')
  const frame = element.parentElement
  if (text.trim() === '' || !range || !drawn || !frame) return null
  const row = range.start.y - screen.buffer.active.viewportY
  if (row < 0 || row >= screen.rows) return null
  const cells = drawn.getBoundingClientRect()
  const origin = frame.getBoundingClientRect()
  const rowHeight = cells.height / screen.rows
  const cellWidth = cells.width / screen.cols
  return {
    text,
    top: Math.max(0, cells.top - origin.top + row * rowHeight - TOOLBAR_HEIGHT),
    left: Math.min(
      Math.max(0, cells.left - origin.left + range.start.x * cellWidth),
      origin.width - TOOLBAR_WIDTH,
    ),
  }
}

function allText(screen: XTerm | null): string {
  if (!screen) return ''
  const buffer = screen.buffer.active
  const lines: string[] = []
  for (let row = 0; row < buffer.length; row += 1) {
    const line = buffer.getLine(row)
    if (!line) continue
    const text = line.translateToString(true)
    // A wrapped row continues the one before it; joined, a long line copies as one.
    if (line.isWrapped && lines.length > 0) lines[lines.length - 1] += text
    else lines.push(text)
  }
  while (lines.length > 0 && lines.at(-1)?.trim() === '') lines.pop()
  return lines.join('\n')
}
