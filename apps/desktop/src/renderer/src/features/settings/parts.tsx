import { Switch } from '@base-ui/react/switch'
import { type ReactNode, useState } from 'react'

import { cn } from '@/lib/utils'

/** A settings page: its title, what it is for, and its sections. */
export function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children: ReactNode
}) {
  return (
    <div className="h-full overflow-auto px-[clamp(20px,4vw,48px)] pt-6.5 pb-10">
      <h2 className="mb-1 text-[20px] font-medium tracking-[-0.02em]">{title}</h2>
      <p className="mb-5 max-w-[620px] text-subtle-foreground">{lead}</p>
      {children}
    </div>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6 max-w-[720px]">
      <h4 className="mb-2 text-[12.5px] font-medium text-muted-foreground">{title}</h4>
      <div className="flex flex-col gap-px overflow-hidden rounded-lg">{children}</div>
    </section>
  )
}

export function Row({
  title,
  detail,
  children,
}: {
  title: ReactNode
  detail?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-13 items-center gap-3.5 bg-raised px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-foreground">{title}</div>
        {detail && <div className="text-[12px] text-muted-foreground">{detail}</div>}
      </div>
      {children}
    </div>
  )
}

export function Toggle({
  label,
  on,
  onChange,
}: {
  label: string
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <Switch.Root
      aria-label={label}
      checked={on}
      onCheckedChange={onChange}
      className="relative h-4.5 w-7.5 flex-none rounded-full bg-selected outline-none focus-visible:ring-1 focus-visible:ring-ring data-checked:bg-primary"
    >
      <Switch.Thumb className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-subtle-foreground transition-transform duration-150 ease-out-quint data-checked:translate-x-3 data-checked:bg-primary-foreground motion-reduce:transition-none" />
    </Switch.Root>
  )
}

/** A text field that saves when it loses focus or on Enter; Escape puts the saved value back. */
export function Field({
  label,
  value,
  placeholder,
  onSave,
  className,
}: {
  label: string
  value: string
  placeholder?: string
  onSave: (text: string) => void
  className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    if (draft !== null && draft !== value) onSave(draft)
    setDraft(null)
  }
  return (
    <input
      aria-label={label}
      value={draft ?? value}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') save()
        if (event.key === 'Escape') setDraft(null)
      }}
      className={cn(
        'h-7.5 rounded-md bg-card px-2.5 font-mono text-[12px] text-subtle-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring',
        className,
      )}
    />
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm bg-hover px-1.25 py-px font-mono text-[11px] text-subtle-foreground">
      {children}
    </kbd>
  )
}

/** A short state, such as "Ready", in the colour of what it means. */
export function Chip({ tone, children }: { tone: 'good' | 'attention'; children: ReactNode }) {
  return (
    <span
      className={cn(
        'flex-none rounded-full px-2 py-0.5 text-[12px]',
        tone === 'good' ? 'bg-progress/10 text-progress' : 'bg-attention/10 text-attention',
      )}
    >
      {children}
    </span>
  )
}
