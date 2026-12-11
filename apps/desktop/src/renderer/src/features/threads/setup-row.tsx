import type { ThreadId } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { SetupProgress } from '@/features/line/line-note'
import { showError } from '@/features/notices/show'

/** The setup running before a thread's first turn, with the last line it printed. */
export function SetupRow({
  thread,
  command,
  startedAt,
}: {
  thread: ThreadId
  command: string
  startedAt: number
}) {
  const [line, setLine] = useState<string | null>(null)
  const [skipping, setSkipping] = useState(false)
  useEffect(
    () =>
      window.ferro.onNotice((notice) => {
        if (notice.method === 'setup.output' && notice.params.thread === thread)
          setLine(notice.params.line)
      }),
    [thread],
  )
  const skip = () => {
    setSkipping(true)
    window.ferro.request('thread.skipSetup', { thread }).catch((error: unknown) => {
      setSkipping(false)
      showError(error instanceof Error ? error.message : String(error))
    })
  }
  return (
    <SetupProgress
      command={command}
      startedAt={startedAt}
      line={line}
      onSkip={skipping ? null : skip}
    />
  )
}
