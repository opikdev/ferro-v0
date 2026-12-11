import type MermaidApi from 'mermaid'
import { useEffect, useState } from 'react'

type Mermaid = typeof MermaidApi

/** A diagram that hasn't drawn by then is shown as its source. */
const RENDER_TIMEOUT_MS = 15_000
/** Drawn diagrams kept, so scrolling back past one doesn't draw it again. */
const MAX_REMEMBERED = 64

// Mermaid is large: it loads with the first diagram, never with the app.
let loading: Promise<Mermaid> | undefined

function loadMermaid(): Promise<Mermaid> {
  loading ??= import('mermaid').then(
    (module) => module.default,
    (error: unknown) => {
      // The next diagram tries the load again rather than every later one failing.
      loading = undefined
      throw error
    },
  )
  return loading
}

// Mermaid keeps one global config and one scratch node, so diagrams draw one at a time.
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task)
  queue = run.catch(() => undefined)
  return run
}

/** Drawn SVG by source; `null` remembers source Mermaid can't draw, so it isn't tried again. */
const remembered = new Map<string, string | null>()
let drawn = 0

function remember(source: string, svg: string | null): void {
  remembered.delete(source)
  remembered.set(source, svg)
  const oldest = remembered.keys().next().value
  if (remembered.size > MAX_REMEMBERED && oldest !== undefined) remembered.delete(oldest)
}

/** Ferro's own colours, read from the page so a diagram matches the theme it sits in. */
function themeVariables(): Record<string, string> {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return {
    background: token('--card'),
    primaryColor: token('--selected'),
    primaryTextColor: token('--foreground'),
    primaryBorderColor: token('--ring'),
    secondaryColor: token('--hover'),
    tertiaryColor: token('--raised'),
    lineColor: token('--subtle-foreground'),
    textColor: token('--foreground'),
    noteBkgColor: token('--raised'),
    noteTextColor: token('--foreground'),
    fontFamily: style.fontFamily,
    fontSize: '13px',
  }
}

async function draw(source: string): Promise<string | null> {
  const mermaid = await loadMermaid()
  drawn += 1
  const id = `ferro-diagram-${drawn}`
  mermaid.initialize({
    startOnLoad: false,
    // Labels can't carry script or links out of the app.
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'base',
    darkMode: true,
    themeVariables: themeVariables(),
  })
  try {
    if (!(await mermaid.parse(source, { suppressErrors: true }))) return null
    return (await mermaid.render(id, source)).svg
  } catch {
    return null
  } finally {
    // Mermaid measures in a node on <body>, which a failed render can leave behind.
    document.getElementById(id)?.remove()
    document.getElementById(`d${id}`)?.remove()
  }
}

function render(source: string): Promise<string | null> {
  const known = remembered.get(source)
  if (known !== undefined) return Promise.resolve(known)
  return inTurn(async () => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), RENDER_TIMEOUT_MS)
    })
    try {
      const svg = await Promise.race([draw(source), timeout])
      if (svg === 'timeout') return null
      remember(source, svg)
      return svg
    } finally {
      clearTimeout(timer)
    }
  })
}

/** The diagram as SVG: `undefined` while it draws, `null` when Mermaid can't draw it. */
export function useDiagram(source: string): string | null | undefined {
  const [result, setResult] = useState<{ source: string; svg: string | null }>()
  useEffect(() => {
    let current = true
    void render(source).then((svg) => {
      if (current) setResult({ source, svg })
      return undefined
    })
    return () => {
      current = false
    }
  }, [source])
  return result?.source === source ? result.svg : remembered.get(source)
}
