import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'

import { cn } from '@/lib/utils'

interface SegmentedProps<V extends string> {
  label: string
  value: V
  options: readonly { value: V; label: string }[]
  onChange: (value: V) => void
  className?: string
}

/** One choice out of a few, side by side. */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: SegmentedProps<V>) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(pressed) => {
        // Pressing the chosen segment again would leave none chosen.
        const [next] = pressed
        if (next !== undefined) onChange(next)
      }}
      className={cn('inline-flex gap-0.5 rounded-[7px] bg-raised p-0.5', className)}
    >
      {options.map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          className="h-6 rounded-[5px] px-2.5 text-[12px] whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring data-pressed:bg-selected data-pressed:text-foreground"
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  )
}
