import type { ContextUsage } from '@ferro/protocol'
import { ArrowUp02Icon, StopIcon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface ComposerProps {
  placeholder: string
  /** A turn is running: the button stops it instead of sending. */
  running?: boolean
  context?: ContextUsage | null
  /** Resolves `true` once sent, which clears the text. */
  onSend: (prompt: string) => Promise<boolean>
  onStop?: () => void
  /** Shown above the text, such as review comments that go with the message. */
  attachments?: ReactNode
  /** Pickers on the button row, such as the model. */
  controls?: ReactNode
  /** Takes the focus when shown, for a view opened to write in. */
  focusOnShow?: boolean
  /** Shown under the box, such as where new work will run. */
  children?: ReactNode
  /** What the box starts with, such as an issue to work on. */
  initialText?: string
}

export function Composer({
  placeholder,
  running = false,
  context = null,
  onSend,
  onStop,
  attachments,
  controls,
  focusOnShow = false,
  children,
  initialText = '',
}: ComposerProps) {
  const [text, setText] = useState(initialText)
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focusOnShow) input.current?.focus()
  }, [focusOnShow])

  const send = async () => {
    const prompt = text.trim()
    if (prompt === '' || running || sending) {
      input.current?.focus()
      return
    }
    setSending(true)
    const sent = await onSend(prompt)
    setSending(false)
    if (sent) setText('')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void send()
  }

  return (
    <div>
      <div className="rounded-[14px] bg-raised pt-3 pr-3 pb-2 pl-3.5 ring-1 ring-border ring-inset">
        {attachments}
        <textarea
          ref={input}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label="Message"
          className="h-11 w-full resize-none border-0 bg-transparent text-[14px] leading-normal text-foreground outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-1">
          {controls}
          <span className="flex-1" />
          {context && <ContextRing usage={context} />}
          {running && onStop ? (
            <RoundButton label="Stop" onClick={onStop} className="bg-foreground text-background">
              <Icon icon={StopIcon} size="md" />
            </RoundButton>
          ) : (
            <RoundButton
              label="Send"
              onClick={() => void send()}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              <Icon icon={ArrowUp02Icon} size="md" />
            </RoundButton>
          )}
        </div>
      </div>
      {children}
    </div>
  )
}

function RoundButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string
  onClick: () => void
  className: string
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className={`grid size-7.5 flex-none place-items-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-ring ${className}`}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

const RING_RADIUS = 7
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

/** How full the agent's context is, as a ring that fills clockwise. */
function ContextRing({ usage }: { usage: ContextUsage }) {
  const ratio = usage.window > 0 ? Math.min(usage.used / usage.window, 1) : 0
  const label = `Context ${Math.round(ratio * 100)}% used`
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="mr-1.5 grid place-items-center" />}>
        <svg viewBox="0 0 20 20" role="img" className="size-4.5">
          <title>{label}</title>
          <circle
            cx="10"
            cy="10"
            r={RING_RADIUS}
            fill="none"
            stroke="var(--color-selected)"
            strokeWidth="2.2"
          />
          <circle
            cx="10"
            cy="10"
            r={RING_RADIUS}
            fill="none"
            stroke="var(--color-subtle-foreground)"
            strokeWidth="2.2"
            strokeDasharray={RING_LENGTH}
            strokeDashoffset={RING_LENGTH * (1 - ratio)}
            transform="rotate(-90 10 10)"
          />
        </svg>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
