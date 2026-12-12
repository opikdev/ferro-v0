import type { ThreadId } from '@ferro/protocol'

import { useLayout } from '@/features/layout/store'
import { focusComposer } from '@/features/threads/composer-focus'
import { draftOf, setDraft, threadDraft } from '@/features/threads/drafts'

/** Lines of a crashed program's output sent with its error; the cause is usually near the end. */
export const ERROR_LINES = 40

/**
 * Puts terminal output in the thread's message as a quoted block, under `intro`, and takes the
 * user there to say what they want done with it.
 */
export function askAboutOutput(thread: ThreadId, intro: string, output: string): void {
  const draft = threadDraft(thread)
  const text = draftOf(draft).trimEnd()
  const block = `${intro}\n\n\`\`\`\n${output.trimEnd()}\n\`\`\`\n\n`
  setDraft(draft, text === '' ? block : `${text}\n\n${block}`)
  useLayout.getState().openThread(thread)
  focusComposer(draft)
}

/** The last `count` lines of a terminal's text, with escape sequences and blank tail removed. */
export function lastLines(text: string, count = ERROR_LINES): string {
  // A carriage return without a newline redraws its line, as a progress bar does; the last draw shows.
  const lines = stripAnsi(text)
    .split('\n')
    .map((line) => line.replace(/\r$/, '').split('\r').at(-1) ?? '')
  while (lines.length > 0 && lines.at(-1)?.trim() === '') lines.pop()
  return lines.slice(-count).join('\n')
}

// CSI sequences (colours, cursor moves) and OSC sequences (titles, links).
// oxlint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '')
}
