import type { Attachment, ContextUsage, SendMode } from '@ferro/protocol'
import { ArrowUp02Icon, PlusSignIcon, StopIcon } from '@hugeicons/core-free-icons'
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/components/ui/input-group'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { registerCommand } from '@/features/commands/registry'
import { type Anchor, placeDictated } from '@/features/dictation/dictated-text'
import { DictationButton } from '@/features/dictation/dictation-button'
import { downloadSpeechModel, useSpeechModel } from '@/features/dictation/store'
import { useDictation } from '@/features/dictation/use-dictation'
import { isHere, usePlace } from '@/features/layout/place'
import { cn } from '@/lib/utils'

import { attachFiles } from './attach'
import { AttachmentChips } from './attachment-chips'
import { takeFocusRequest, useComposerFocus } from './composer-focus'
import { contextLevel, tokens } from './context-level'
import {
  clearDraft,
  type DraftKey,
  draftAttachmentsOf,
  draftOf,
  setDraft,
  setDraftAttachments,
  useDraft,
  useDraftAttachments,
} from './drafts'
import { SuggestionList } from './suggestions'
import { type Suggest, useSuggestions } from './use-suggestions'

/** The shell is a field, but the always-focused box keeps its quiet ring instead of the kit's focus ring. */
const SHELL_FOCUS =
  'has-[[data-slot=input-group-control]:focus-visible]:[&:not(:has([popover]_[data-slot=input-group-control]:focus-visible))]:border-transparent has-[[data-slot=input-group-control]:focus-visible]:[&:not(:has([popover]_[data-slot=input-group-control]:focus-visible))]:ring-1 has-[[data-slot=input-group-control]:focus-visible]:[&:not(:has([popover]_[data-slot=input-group-control]:focus-visible))]:ring-border'

interface ComposerProps {
  placeholder: string
  /** Work is running: Stop shows, and a message waits in the queue unless steered. */
  running?: boolean
  /** The running turn takes a message, so ⌘↵ adds it there instead of queueing it. */
  steers?: boolean
  context?: ContextUsage | null
  /** Resolves `true` once sent, which clears the text and files. */
  onSend: (prompt: string, mode: SendMode, attachments: readonly Attachment[]) => Promise<boolean>
  onStop?: () => void
  /** Shown above the text, such as review comments that go with the message. */
  attachments?: ReactNode
  /** Pickers on the button row, such as the model. */
  controls?: ReactNode
  /** Takes the focus when shown, for a view opened to write in. */
  focusOnShow?: boolean
  /** Shown under the box, such as where new work will run. */
  children?: ReactNode
  /** Where the text is kept until it's sent, so switching away or quitting loses nothing. */
  draft: DraftKey
  /** Earlier prompts for ↑ and ↓, newest first. */
  history?: readonly string[]
  /** What `@` and `/` offer as they're typed. */
  suggest?: Suggest | undefined
  /** Why nothing can be sent yet, shown where Send would be; the box stays open to write in. */
  blocked?: string | null
}

/** Where history stands: which prompt is shown, and the draft to go back to past the newest. */
interface Recall {
  at: number
  stash: string
}

const NO_HISTORY: readonly string[] = []

export function Composer({
  placeholder,
  running = false,
  steers = false,
  context = null,
  onSend,
  onStop,
  attachments,
  controls,
  focusOnShow = false,
  children,
  draft,
  history = NO_HISTORY,
  suggest,
  blocked = null,
}: ComposerProps) {
  const text = useDraft(draft)
  const setText = (next: string) => setDraft(draft, next)
  const files = useDraftAttachments(draft)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [recall, setRecall] = useState<Recall | null>(null)
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const menu = useSuggestions({ text, setText, input, suggest })
  useEffect(() => {
    if (focusOnShow) input.current?.focus()
  }, [focusOnShow])
  useEffect(() => {
    const box = input.current
    if (!box) return undefined
    const answer = () => {
      // A composer in a background tab can't take the focus; it answers once its tab shows.
      if (!box.checkVisibility() || !takeFocusRequest(draft)) return
      box.focus()
      box.setSelectionRange(box.value.length, box.value.length)
    }
    const shown = new IntersectionObserver(answer)
    shown.observe(box)
    answer()
    const stop = useComposerFocus.subscribe(answer)
    return () => {
      stop()
      shown.disconnect()
    }
  }, [draft])

  const anchor = useRef<Anchor | null>(null)
  const dictation = useDictation({
    onHeard: (heard) => {
      if (anchor.current) setText(placeDictated(anchor.current, heard).text)
    },
    // Esc takes back what was said, leaving the text as it was.
    onCancel: () => {
      if (anchor.current) setText(anchor.current.before + anchor.current.after)
      anchor.current = null
    },
  })
  const dictating = dictation.phase !== 'idle'

  const startDictating = () => {
    const box = input.current
    const from = box?.selectionStart ?? text.length
    const to = box?.selectionEnd ?? text.length
    anchor.current = { before: text.slice(0, from), after: text.slice(to) }
    setRecall(null)
    void dictation.start()
  }

  /** Puts the final text in place of the live one; returns the whole message. */
  const stopDictating = async (): Promise<string> => {
    const final = await dictation.finish()
    const around = anchor.current
    anchor.current = null
    if (final === null || !around) return draftOf(draft)
    const placed = placeDictated(around, final)
    setText(placed.text)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(placed.caret, placed.caret)
    })
    return placed.text
  }

  const toggleDictation = () => {
    if (dictation.phase === 'idle') startDictating()
    else if (dictation.phase !== 'finishing') void stopDictating()
  }

  const onDictate = useEffectEvent(() => {
    const model = useSpeechModel.getState().model
    if (model?.state === 'ready') toggleDictation()
    else if (model?.state === 'missing' || model?.state === 'failed') downloadSpeechModel()
  })
  // Every card's composer listens; the one the user is in takes it.
  const place = usePlace()
  useEffect(
    () => registerCommand('dictate', { run: () => onDictate(), enabled: () => isHere(place) }),
    [place],
  )

  const send = async (mode: SendMode) => {
    if (dictation.phase === 'finishing' || blocked !== null) return
    const prompt = (dictating ? await stopDictating() : text).trim()
    if (prompt === '' || sending) {
      input.current?.focus()
      return
    }
    setSending(true)
    const sent = await onSend(prompt, mode, files)
    setSending(false)
    if (sent) {
      clearDraft(draft)
      setRecall(null)
    }
  }

  const attach = async (picked: readonly File[]) => {
    if (picked.length === 0) return
    const kept = await attachFiles(picked)
    // Read afresh: the draft may have changed while the files went over.
    if (kept.length > 0) setDraftAttachments(draft, [...draftAttachmentsOf(draft), ...kept])
    input.current?.focus()
  }

  const detach = (attachment: Attachment) =>
    setDraftAttachments(
      draft,
      draftAttachmentsOf(draft).filter((each) => each.id !== attachment.id),
    )

  const stop = () => {
    onStop?.()
    // The button turns back into Send or goes, so the caret is the place to be.
    input.current?.focus()
  }

  const show = (prompt: string, next: Recall | null) => {
    setRecall(next)
    setText(prompt)
  }

  /** ↑ from the first character steps back through earlier prompts; ↓ from the last returns. */
  const step = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const box = event.currentTarget
    const atStart = box.selectionStart === 0 && box.selectionEnd === 0
    const atEnd = box.selectionStart === box.value.length
    if (event.key === 'ArrowUp' && (recall !== null || atStart)) {
      const at = recall === null ? 0 : recall.at + 1
      const prompt = history[at]
      if (prompt === undefined) return false
      show(prompt, { at, stash: recall?.stash ?? text })
      return true
    }
    if (event.key === 'ArrowDown' && recall !== null && atEnd) {
      const at = recall.at - 1
      show(history[at] ?? recall.stash, at < 0 ? null : { at, stash: recall.stash })
      return true
    }
    return false
  }

  /** While work runs a message waits its turn; ⌘ hands it to the running turn instead. */
  const mode = (command: boolean): SendMode => {
    if (!running) return 'now'
    return command && steers ? 'steer' : 'queue'
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While dictating the box only listens; ↵ still sends what was said.
    if (dictating) {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault()
        void send(mode(event.metaKey))
      }
      return
    }
    if (menu.onKeyDown(event)) {
      event.preventDefault()
      // Esc that closes the menu shouldn't also close the view around it.
      event.stopPropagation()
      return
    }
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send(mode(event.metaKey))
    } else if (!event.shiftKey && !event.metaKey && step(event)) {
      event.preventDefault()
    }
  }

  const hasText = text.trim() !== ''

  return (
    <div
      className="relative"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        const to = event.relatedTarget
        if (!(to instanceof Node && event.currentTarget.contains(to))) setDragging(false)
      }}
      onDrop={(event) => {
        if (event.dataTransfer.files.length === 0) return
        event.preventDefault()
        setDragging(false)
        void attach([...event.dataTransfer.files])
      }}
    >
      {menu.offer && (
        <SuggestionList
          items={menu.offer.items}
          highlight={menu.highlight}
          label={menu.offer.label}
          empty={menu.offer.empty}
          onHighlight={menu.setHighlight}
          onPick={menu.pick}
        />
      )}
      <InputGroup
        className={cn(
          'h-auto items-stretch rounded-3xl border-0 bg-raised pt-3 pr-3 pb-3 pl-3.5 ring-1 ring-border ring-inset dark:bg-raised',
          SHELL_FOCUS,
          dragging && 'ring-2 ring-primary',
        )}
      >
        {attachments}
        {files.length > 0 && (
          <div className="mb-2">
            <AttachmentChips attachments={files} onRemove={detach} />
          </div>
        )}
        <InputGroupTextarea
          ref={input}
          value={text}
          onChange={(event) => {
            setRecall(null)
            setText(event.target.value)
            menu.track(event.target)
          }}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            // Copied text can come with a picture of itself; then the text is what's meant.
            const pasted = [...event.clipboardData.files]
            if (pasted.length === 0 || event.clipboardData.getData('text/plain') !== '') return
            event.preventDefault()
            void attach(pasted)
          }}
          {...menu.inputProps}
          // What's said lands at the caret, so typing waits until the dictation ends.
          readOnly={dictating}
          placeholder={dictating ? 'Listening…' : placeholder}
          aria-label="Message"
          // Grows with the text up to a part of the window, then scrolls.
          className="max-h-[40vh] min-h-11 flex-none p-0 text-[14px] leading-normal text-foreground placeholder:text-faint md:text-[14px]"
        />
        <InputGroupAddon
          align="block-end"
          // 5.5px: the gap the field once got from its text baseline; the layout is tuned to it.
          className="order-none mt-[5.5px] h-7.5 cursor-default gap-1 p-0 text-[length:inherit] font-normal"
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Attach files"
                  onClick={() => picker.current?.click()}
                />
              }
            >
              <Icon icon={PlusSignIcon} />
            </TooltipTrigger>
            <TooltipContent>Attach files, or paste or drop them</TooltipContent>
          </Tooltip>
          <Input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const picked = [...(event.currentTarget.files ?? [])]
              event.currentTarget.value = ''
              void attach(picked)
            }}
          />
          {controls}
          <span className="flex-1" />
          {context && <ContextRing usage={context} />}
          {running && hasText && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button size="pick" variant="secondary" onClick={() => void send('queue')} />
                }
              >
                Queue
              </TooltipTrigger>
              <TooltipContent>Sends when the work ends ↵</TooltipContent>
            </Tooltip>
          )}
          <DictationButton dictation={dictation} onToggle={toggleDictation} />
          {running && onStop ? (
            <RoundButton
              label="Stop"
              onClick={stop}
              className="bg-foreground text-background hover:bg-foreground hover:text-background"
            >
              <Icon icon={StopIcon} size="md" />
            </RoundButton>
          ) : blocked !== null ? (
            <span className="px-1.5 text-[12px] whitespace-nowrap text-muted-foreground">
              {blocked}
            </span>
          ) : (
            // Stays in place when the box is empty, greyed, so the row doesn't shift as you type.
            <RoundButton
              label="Send"
              onClick={() => void send('now')}
              disabled={!hasText && !sending}
              className={hasText || sending ? 'orb' : 'bg-selected text-faint'}
            >
              {sending ? (
                <Spinner className="size-4 motion-reduce:animate-none" />
              ) : (
                <Icon icon={ArrowUp02Icon} size="md" />
              )}
            </RoundButton>
          )}
        </InputGroupAddon>
      </InputGroup>
      {running && hasText && (
        <p className="flex gap-3 px-3.5 pt-1.5 text-[11.5px] text-faint">
          <span>↵ queue</span>
          {steers && <span>⌘↵ send to the running turn</span>}
        </p>
      )}
      {children}
    </div>
  )
}

function RoundButton({
  label,
  onClick,
  disabled = false,
  className,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  className: string
  children: ReactNode
}) {
  const shape = cn('size-7.5 flex-none rounded-full disabled:opacity-100', className)
  // A disabled button gets no hover, so there's no tooltip to show.
  if (disabled) {
    return (
      <Button variant="ghost" size="icon" aria-label={label} disabled className={shape}>
        {children}
      </Button>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            onClick={onClick}
            className={shape}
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
const RING_STROKE = {
  calm: 'var(--color-subtle-foreground)',
  filling: 'var(--color-attention)',
  full: 'var(--color-destructive)',
} as const

/** How full the agent's context is, as a ring that fills clockwise. */
function ContextRing({ usage }: { usage: ContextUsage }) {
  const level = contextLevel(usage)
  if (level === null) return null
  const ratio = Math.min(usage.used / usage.window, 1)
  const label = `Context ${Math.round(ratio * 100)}% used · ${tokens(usage.used)} of ${tokens(usage.window)} tokens`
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
            stroke={RING_STROKE[level]}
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
