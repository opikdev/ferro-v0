import type { ThreadId } from '@ferro/protocol'

import { useLayout } from '@/features/layout/store'
import { showError } from '@/features/notices/show'
import { attachFiles } from '@/features/threads/attach'
import { focusComposer } from '@/features/threads/composer-focus'
import { draftAttachmentsOf, setDraftAttachments, threadDraft } from '@/features/threads/drafts'

/** Takes a picture of the page and adds it to the thread's message, for the agent to see. */
export async function screenshotToMessage(thread: ThreadId, guest: number): Promise<void> {
  let png: string
  try {
    png = await window.ferro.preview.capture(guest)
  } catch (error) {
    showError("Couldn't take a screenshot", error instanceof Error ? error.message : '')
    return
  }
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
  const file = new File([bytes], screenshotName(new Date()), { type: 'image/png' })
  const kept = await attachFiles([file])
  if (kept.length === 0) return
  const draft = threadDraft(thread)
  setDraftAttachments(draft, [...draftAttachmentsOf(draft), ...kept])
  useLayout.getState().openThread(thread)
  focusComposer(draft)
}

const two = (part: number) => String(part).padStart(2, '0')

function screenshotName(now: Date): string {
  // `.` between the time's parts, as `:` can't be in a macOS file name.
  return `Browser ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} at ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}.png`
}
