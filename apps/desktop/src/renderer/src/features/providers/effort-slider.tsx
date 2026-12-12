import { Slider } from '@base-ui/react/slider'
import type { Effort } from '@ferro/protocol'
import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

import { useSparks } from './effort-sparks'
import { EFFORT_HINTS, EFFORT_NAMES } from './names'
import { EFFORT_ORDER } from './store'

/** The thumb fills the track's height, so stops sit inset by its radius. */
const THUMB_PX = 22
const POP = { duration: 380, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }

/**
 * How hard the model thinks: a pill track over only the levels the model offers, one dot per
 * level, the level's name above and what it means below. Each level has its own hue (`--effort`,
 * which eases between them) and its own motion: light streams along the fill faster and hotter as
 * the level rises, and the thumb glows and pulses to match (`.effort-*` in index.css). `null`
 * leaves the level to the model's own default until one is picked.
 */
export function EffortSlider({
  levels,
  effort,
  onChange,
}: {
  levels: readonly Effort[]
  effort: Effort | null
  onChange: (effort: Effort) => void
}) {
  const at = effort ? Math.max(0, levels.indexOf(effort)) : 0
  const last = levels.length - 1
  const thumb = useRef<HTMLDivElement>(null)
  const shown = useRef(effort)
  // Heat follows the level's own rank, so a model without Max still burns hot at Extra high.
  const canvas = useSparks(
    effort ? EFFORT_ORDER.indexOf(effort) : 0,
    effort ? at / Math.max(last, 1) : 0,
  )

  useEffect(() => {
    if (shown.current === effort) return
    shown.current = effort
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // `scale` rather than `transform`, which the slider uses to place the thumb.
    thumb.current?.animate({ scale: [1.22, 1] }, POP)
  }, [effort])

  const stop = (index: number) =>
    `calc(${THUMB_PX / 2}px + (100% - ${THUMB_PX}px) * ${index / Math.max(last, 1)})`
  return (
    <div
      data-effort={effort ?? 'default'}
      className="flex-none border-t border-border px-3 pt-2.5 pb-2.5"
    >
      <div className="mb-1.5 flex items-baseline justify-between px-0.5">
        <span className="text-faint">Effort</span>
        <span className="font-medium text-(--effort)">
          {effort ? EFFORT_NAMES[effort] : 'Default'}
        </span>
      </div>
      <Slider.Root
        value={at}
        min={0}
        max={last}
        step={1}
        thumbAlignment="edge"
        onValueChange={(index) => {
          const next = levels[index]
          if (next) onChange(next)
        }}
      >
        <Slider.Control className="flex cursor-pointer items-center">
          <Slider.Track className="effort-track relative h-5.5 w-full rounded-full bg-hover">
            {effort && <Slider.Indicator className="effort-fill rounded-full" />}
            <canvas
              ref={canvas}
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full"
            />
            {levels.map((level, index) => (
              <span
                key={level}
                aria-hidden
                style={{ left: stop(index) }}
                className={cn(
                  'pointer-events-none absolute top-1/2 size-1 -translate-1/2 rounded-full transition-colors duration-300',
                  effort && index < at ? 'bg-(--effort)' : 'bg-faint/60',
                )}
              />
            ))}
            <Slider.Thumb
              ref={thumb}
              aria-label="Effort"
              getAriaValueText={(_, index) => EFFORT_NAMES[levels[index] ?? 'low']}
              className={cn(
                'effort-thumb size-5.5 cursor-grab rounded-full bg-foreground outline-none active:cursor-grabbing',
                !effort && 'opacity-40',
              )}
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <p className="mt-1.5 truncate px-0.5 text-[11.5px] text-faint">
        {effort ? EFFORT_HINTS[effort] : 'Left to the model. Pick a level to set one.'}
      </p>
    </div>
  )
}

/** In place of the slider when the model has no levels to pick from. */
export function EffortFixed({ only }: { only: Effort | undefined }) {
  return (
    <div className="flex flex-none items-baseline justify-between border-t border-border px-3.5 py-2.5">
      <span className="text-faint">Effort</span>
      <span className="text-[11.5px] text-faint">
        {only ? `Always ${EFFORT_NAMES[only]} on this model` : 'Not adjustable on this model'}
      </span>
    </div>
  )
}
