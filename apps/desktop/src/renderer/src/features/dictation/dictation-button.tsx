import type { SpeechModel } from '@ferro/protocol'
import { Loading03Icon, Mic01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useKeys } from '@/features/commands/use-keymap'
import { cn } from '@/lib/utils'

import { formatChord } from '../../../../shared/commands'
import { downloadSpeechModel, useSpeechModel } from './store'
import type { Dictation } from './use-dictation'

const MEGABYTE = 1_000_000
/** The meter's bars, in px: a floor so silence still shows a line, and the loudest height. */
const BAR_MIN = 2
const BAR_MAX = 16

/** The microphone: gets the speech model the first time, then starts and stops dictation. */
export function DictationButton({
  dictation,
  onToggle,
}: {
  dictation: Dictation
  onToggle: () => void
}) {
  const model = useSpeechModel((state) => state.model)
  const [keys] = useKeys('dictate')
  const shortcut = keys ? formatChord(keys) : ''
  if (!model) return null
  if (model.state === 'downloading') return <Downloading model={model} />
  if (model.state !== 'ready') {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon"
              variant="ghost"
              aria-label="Dictate"
              onClick={downloadSpeechModel}
            />
          }
        >
          <Icon icon={Mic01Icon} size="md" />
        </TooltipTrigger>
        <TooltipContent className="max-w-64">
          {model.state === 'failed'
            ? `Couldn't get the speech model: ${model.message}. Click to try again.`
            : `Dictate · first gets the ${Math.round(model.size / MEGABYTE)} MB speech model, which runs on your Mac`}
        </TooltipContent>
      </Tooltip>
    )
  }

  const { phase, levels } = dictation
  const on = phase !== 'idle'
  return (
    <div className="flex items-center gap-1.5">
      {on && <Meter levels={levels} />}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon"
              variant="ghost"
              aria-label={on ? 'Stop dictating' : 'Dictate'}
              aria-pressed={on}
              disabled={phase === 'finishing'}
              onClick={onToggle}
              className={cn(on && 'bg-selected text-foreground')}
            />
          }
        >
          {phase === 'starting' || phase === 'finishing' ? (
            <Icon
              icon={Loading03Icon}
              size="md"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <Icon icon={Mic01Icon} size="md" />
          )}
        </TooltipTrigger>
        <TooltipContent>
          {on ? `Stop dictating ${shortcut} · Esc discards` : `Dictate ${shortcut}`}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

function Meter({ levels }: { levels: readonly number[] }) {
  return (
    <div aria-hidden className="flex h-4 items-center gap-0.5">
      {levels.map((level, index) => (
        <span
          // The bars are positions in time, not items: each slot keeps its place.
          // oxlint-disable-next-line react/no-array-index-key
          key={index}
          className="w-0.5 rounded-full bg-subtle-foreground transition-[height] duration-75 motion-reduce:transition-none"
          style={{ height: BAR_MIN + level * (BAR_MAX - BAR_MIN) }}
        />
      ))}
    </div>
  )
}

const RING_RADIUS = 7
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

function Downloading({ model }: { model: Extract<SpeechModel, { state: 'downloading' }> }) {
  const done = model.size === 0 ? 0 : model.received / model.size
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="grid size-7.5 place-items-center text-primary" />}>
        <progress value={done} max={1} className="sr-only">
          Getting the speech model
        </progress>
        <svg aria-hidden viewBox="0 0 18 18" className="size-4.5 -rotate-90">
          <circle
            cx="9"
            cy="9"
            r={RING_RADIUS}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth="2"
          />
          <circle
            cx="9"
            cy="9"
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={RING_LENGTH}
            strokeDashoffset={RING_LENGTH * (1 - done)}
          />
        </svg>
      </TooltipTrigger>
      <TooltipContent>
        Getting the speech model · {Math.round(done * 100)}% of {Math.round(model.size / MEGABYTE)}{' '}
        MB
      </TooltipContent>
    </Tooltip>
  )
}
