import '@xterm/xterm/css/xterm.css'
import type { Terminal, TerminalOutput } from '@ferro/protocol'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal as XTerm } from '@xterm/xterm'
import { useEffect, useRef } from 'react'

import { TERMINAL_THEME } from '@/features/code/theme'
import { Surface } from '@/features/layout/surface'

const FONT_FAMILY = "'Geist Mono Variable', ui-monospace, monospace"
const FONT_SIZE = 12
const SCROLLBACK_LINES = 10_000

/** A live view of a terminal ferrod runs: what it printed before, then what it prints now. */
export function TerminalScreen({ terminal }: { terminal: Terminal }) {
  const host = useRef<HTMLDivElement>(null)
  const xterm = useRef<XTerm | null>(null)
  const id = terminal.id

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
        allowProposedApi: false,
        macOptionIsMeta: true,
      })
      xterm.current = screen
      const fit = new FitAddon()
      screen.loadAddon(fit)
      screen.loadAddon(new WebLinksAddon((_event, uri) => window.open(uri)))
      screen.open(element)
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      screen.loadAddon(webgl)
      fit.fit()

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
          return undefined
        })
        .catch(report)

      const input = screen.onData((data) => {
        window.ferro.request('terminal.write', { terminal: id, data }).catch(report)
      })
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
      const observer = new ResizeObserver(() => fit.fit())
      observer.observe(element)
      screen.focus()

      cleanups.push(() => {
        observer.disconnect()
        input.dispose()
        resize.dispose()
        stopNotices()
        screen.dispose()
        xterm.current = null
      })
    }

    void start()
    return () => {
      disposed = true
      for (const cleanup of cleanups) cleanup()
    }
  }, [id])

  useEffect(() => {
    if (xterm.current) xterm.current.options.disableStdin = terminal.ended
  }, [terminal.ended])

  return (
    <Surface>
      <div ref={host} className="min-h-0 flex-1 overflow-hidden px-3 py-2.5" />
    </Surface>
  )
}
