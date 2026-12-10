import { useEffect, useState } from 'react'
import type { ThemedToken } from 'shiki/core'

import { highlight } from './highlight'

/** `code`'s lines as tokens once highlighted; `undefined` until then or if it can't be. */
export function useHighlight(code: string, path: string): ThemedToken[][] | undefined {
  const [result, setResult] = useState<{ code: string; lines: ThemedToken[][] } | null>(null)
  useEffect(() => {
    let current = true
    highlight(code, path)
      .then((lines) => {
        if (current && lines) setResult({ code, lines })
        return undefined
      })
      .catch((error: unknown) => console.error(`could not highlight ${path}:`, error))
    return () => {
      current = false
    }
  }, [code, path])
  return result?.code === code ? result.lines : undefined
}
