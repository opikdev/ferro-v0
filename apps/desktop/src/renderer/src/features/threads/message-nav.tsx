import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import type { RefObject } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useMessageScroller, useMessageScrollerVisibility } from '@/components/ui/message-scroller'
import { isEditable } from '@/features/commands/keys'
import { usePlaceCommand } from '@/features/layout/use-place-command'

import type { Transcript } from './transcript'

/** How much of a prompt the peek shows. */
const PEEK_CHARS = 60
const VIEWPORT = '[data-slot=message-scroller-viewport]'
/** A message starting this close below the top of the view is the one being read. */
const TOP_ZONE_PX = 48
/** A jumped-to message settles a few pixels off the top; this much counts as at its start. */
const TOP_SLACK_PX = 12

/**
 * Tells the scroller the user is moving it, so it stops holding to the newest message. It learns
 * that from wheel, touch and keys on its viewport, and the keymap takes ⌘↑ and ⌘F before them.
 */
export function stopFollowing(viewport: Element): void {
  viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
}

/** A field with text keeps ⌘↑ and ⌘↓ for moving its caret. */
function keysFree(): boolean {
  const target = document.activeElement
  if (!isEditable(target)) return true
  return (
    !(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) ||
    target.value === ''
  )
}

/** ⌘↑ and ⌘↓ step through the user's messages, and a running turn's prompt stays in reach. */
export function MessageNav({
  transcript,
  root,
  running,
}: {
  transcript: Transcript
  root: RefObject<HTMLElement | null>
  running: boolean
}) {
  const { scrollToMessage } = useMessageScroller()
  // The scroller's own jump keeps room below the last message, so even it can reach the top.
  const bringToTop = (viewport: Element, id: string) => {
    stopFollowing(viewport)
    scrollToMessage(id, { behavior: 'instant' })
  }
  const prompts = transcript.turns.filter((turn) => turn.source === 'user').map((turn) => turn.id)
  const jump = (by: 1 | -1) => {
    const viewport = root.current?.querySelector(VIEWPORT)
    if (!viewport) return
    const edge = viewport.getBoundingClientRect().top
    const tops = prompts.map(
      (id) =>
        viewport.querySelector(`[data-message-id="${CSS.escape(id)}"]`)?.getBoundingClientRect()
          .top ?? Number.POSITIVE_INFINITY,
    )
    // The message being read: the last one that starts at or above the top of the view.
    const current = tops.findLastIndex((top) => top <= edge + TOP_ZONE_PX)
    // From partway through a message, ⌘↑ goes back to its start first.
    const back = current >= 0 && (tops[current] ?? 0) < edge - TOP_SLACK_PX ? current : current - 1
    const target = prompts[by === -1 ? back : current + 1]
    if (target !== undefined) bringToTop(viewport, target)
  }
  usePlaceCommand('previousMessage', root, () => jump(-1), keysFree)
  usePlaceCommand('nextMessage', root, () => jump(1), keysFree)

  const { visibleMessageIds } = useMessageScrollerVisibility()
  const last = transcript.turns.findLast((turn) => turn.source === 'user')
  // While it works, the prompt it works on is one click away once it scrolls out of sight.
  if (!running || !last || visibleMessageIds.length === 0 || visibleMessageIds.includes(last.id)) {
    return null
  }
  const text = last.prompt.replace(/\s+/g, ' ').trim()
  return (
    <Button
      variant="secondary"
      onClick={() => {
        const viewport = root.current?.querySelector(VIEWPORT)
        if (viewport) bringToTop(viewport, last.id)
      }}
      className="absolute top-2 left-1/2 z-10 max-w-[70%] -translate-x-1/2 rounded-full bg-raised px-3 text-[12px] text-subtle-foreground shadow-popover hover:bg-raised hover:text-foreground"
    >
      <Icon icon={ArrowUp02Icon} />
      <span className="truncate">
        {text.length > PEEK_CHARS ? `${text.slice(0, PEEK_CHARS)}…` : text}
      </span>
    </Button>
  )
}
