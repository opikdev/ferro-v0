import { useEffect, useState } from 'react'
import type { ThemedToken } from 'shiki/core'

import { highlight, highlightIn } from './highlight'

/** A file's lines as tokens once highlighted; `undefined` until then or if it can't be. */
export function useHighlight(code: string, path: string): ThemedToken[][] | undefined {
  return useTokens(code, path, highlight)
}

/** `code`'s lines in `language` as tokens; `undefined` until then or if it can't be. */
export function useHighlightIn(
  code: string,
  language: string | undefined,
): ThemedToken[][] | undefined {
  return useTokens(code, language, highlightIn)
}

function useTokens<K extends string | undefined>(
  code: string,
  key: K,
  run: (code: string, key: K) => Promise<ThemedToken[][] | null>,
): ThemedToken[][] | undefined {
  const [result, setResult] = useState<{ code: string; lines: ThemedToken[][] } | null>(null)
  useEffect(() => {
    let current = true
    run(code, key)
      .then((lines) => {
        if (current && lines) setResult({ code, lines })
        return undefined
      })
      .catch((error: unknown) => console.error(`could not highlight ${String(key)}:`, error))
    return () => {
      current = false
    }
  }, [code, key, run])
  return result?.code === code ? result.lines : undefined
}
