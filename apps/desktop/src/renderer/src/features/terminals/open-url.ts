import type { ThreadId } from '@ferro/protocol'

import { useLayout } from '@/features/layout/store'

import { isEnded, useTerminals } from './store'

/** Opens an address a terminal printed: the thread's own dev server in Preview, else the browser. */
export function openUrl(thread: ThreadId, url: string): void {
  const served = Object.values(useTerminals.getState().terminals).some(
    (terminal) =>
      terminal?.thread === thread &&
      terminal.purpose === 'devServer' &&
      !isEnded(terminal) &&
      terminal.urls.some((each) => sameOrigin(each, url)),
  )
  if (served) useLayout.getState().show('preview')
  else window.open(url)
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}
