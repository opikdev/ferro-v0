import type { TerminalId } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { stripAnsi } from '@/features/terminals/ask'

/** The web address a CLI prints for when the browser didn't open. */
const WEB_ADDRESS = /https:\/\/[^\s'"<>]+/
const WEB_ADDRESSES = new RegExp(WEB_ADDRESS.source, 'g')
/** A one-time code to type on the sign-in page, as device sign-ins print it. */
const DEVICE_CODE = /\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/

export interface SignInHints {
  url: string | null
  code: string | null
}

/** The sign-in page and any code to type there, from what a sign-in printed. */
export function signInHints(output: string): SignInHints {
  const text = stripAnsi(output)
  return {
    url: WEB_ADDRESS.exec(text)?.[0] ?? null,
    // Not inside an address, whose long tokens can look like a code.
    code: DEVICE_CODE.exec(text.replace(WEB_ADDRESSES, ' '))?.[0] ?? null,
  }
}

/** What a running sign-in printed so far, read as hints; nothing while it hasn't started. */
export function useSignInHints(terminal: TerminalId | null): SignInHints {
  const [output, setOutput] = useState('')
  useEffect(() => {
    if (terminal === null) return
    let printed = ''
    const take = (data: string) => {
      printed += data
      setOutput(printed)
    }
    const stop = window.ferro.onNotice((notice) => {
      if (notice.method === 'terminal.output' && notice.params.terminal === terminal) {
        take(notice.params.data)
      }
    })
    window.ferro
      .request('terminal.scrollback', { terminal })
      .then((scrollback) => take(scrollback.data))
      .catch((error: unknown) => console.error(`could not read the sign-in's output:`, error))
    return () => {
      stop()
      setOutput('')
    }
  }, [terminal])
  return signInHints(output)
}
