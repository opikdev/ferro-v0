import { CheckmarkCircle02Icon, Loading03Icon } from '@hugeicons/core-free-icons'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useDaemonStatus } from '@/features/daemon/status'
import { cn } from '@/lib/utils'

import { useSettings } from './store'

/** How long "Saved" shows beside a field. */
const SAVED_MS = 1200

/** A settings page: its title, what it is for, and its sections, in a column centred on wide windows. */
export function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead?: string
  children: ReactNode
}) {
  return (
    <div className="h-full overflow-auto px-[clamp(20px,4vw,48px)] pt-6.5 pb-10">
      <div className="mx-auto w-full max-w-[720px]">
        <h2 className="mb-1 text-[20px] font-medium tracking-[-0.02em]">{title}</h2>
        {lead ? <p className="mb-5 text-subtle-foreground">{lead}</p> : <div className="h-4" />}
        {children}
      </div>
    </div>
  )
}

export function Section({
  title,
  detail,
  action,
  children,
}: {
  title: string
  /** A line under the rows, for what holds for all of them. */
  detail?: ReactNode
  /** A control beside the heading, such as Reset all. */
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="mb-6">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3">
        <h4 className="text-[12.5px] font-medium text-muted-foreground">{title}</h4>
        {action}
      </div>
      <div className="flex flex-col gap-px overflow-hidden rounded-xl">{children}</div>
      {detail && <p className="mt-2 text-[12px] text-muted-foreground">{detail}</p>}
    </section>
  )
}

/**
 * One setting. `id` lets the palette find it: opening it from there scrolls here and flashes
 * the row.
 */
export function Row({
  id,
  title,
  detail,
  children,
  className,
}: {
  id?: string | undefined
  title: ReactNode
  detail?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const flash = useSettings((state) =>
    id !== undefined && state.flash?.row === id ? state.flash.at : null,
  )
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (flash !== null) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [flash])
  return (
    <div
      ref={ref}
      data-setting={id}
      // A new key restarts the flash each time the row is found again.
      key={flash ?? undefined}
      className={cn(
        'flex min-h-13 items-center gap-3.5 bg-raised px-3.5 py-3',
        flash !== null && 'animate-row-flash',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-foreground">{title}</div>
        {detail && <div className="text-[12px] text-muted-foreground">{detail}</div>}
      </div>
      {children}
    </div>
  )
}

/** In place of a page's rows while ferrod answers, or when it can't. */
export function Waiting({ failed }: { failed?: string }) {
  const daemon = useDaemonStatus((state) => state.state)
  if (daemon === 'unavailable' || failed !== undefined) {
    return (
      <Section title="Unavailable">
        <Row
          title="Ferro's background service isn't answering"
          detail={failed ?? 'These settings come from it. Ferro keeps trying to reach it.'}
        >
          <Button variant="secondary" onClick={() => void window.ferro.daemon.retry()}>
            Try again
          </Button>
        </Row>
      </Section>
    )
  }
  return (
    <Section title="Loading">
      <Row title={<span className="text-muted-foreground">Loading…</span>}>
        <Icon icon={Loading03Icon} className="animate-spin text-faint motion-reduce:animate-none" />
      </Row>
    </Section>
  )
}

/**
 * A text field that saves on Enter or when it loses focus; Escape puts the saved value back.
 * A save shows "Saved" for a moment; one refused, by `validate` or by ferrod, keeps what was
 * typed and says why under it.
 */
export function Field({
  label,
  value,
  placeholder,
  onSave,
  validate,
  mono = true,
  unit,
  className,
}: {
  label: string
  value: string
  placeholder?: string
  onSave: (text: string) => Promise<unknown> | void
  /** Why the text can't be saved, or `null` when it can. */
  validate?: (text: string) => string | null
  mono?: boolean
  /** What the number is in, such as `$` before it or `%` after it. */
  unit?: { before?: string; after?: string }
  className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(0)
  useEffect(() => {
    if (saved === 0) return
    const timer = setTimeout(() => setSaved(0), SAVED_MS)
    return () => clearTimeout(timer)
  }, [saved])

  const save = async () => {
    if (draft === null || draft === value) {
      setDraft(null)
      setError(null)
      return
    }
    const problem = validate?.(draft) ?? null
    if (problem !== null) {
      setError(problem)
      return
    }
    try {
      await onSave(draft)
      setDraft(null)
      setError(null)
      setSaved(Date.now())
    } catch (refused) {
      setError(refused instanceof Error ? refused.message : String(refused))
    }
  }
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex items-center gap-2">
        {saved !== 0 && (
          <output className="flex items-center gap-1 text-[12px] text-primary">
            <Icon icon={CheckmarkCircle02Icon} size="sm" />
            Saved
          </output>
        )}
        {unit?.before && (
          <span className="font-mono text-[12px] text-muted-foreground">{unit.before}</span>
        )}
        <input
          aria-label={label}
          aria-invalid={error !== null}
          value={draft ?? value}
          placeholder={placeholder}
          onChange={(event) => {
            setDraft(event.target.value)
            setError(null)
          }}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void save()
            if (event.key === 'Escape' && (draft !== null || error !== null)) {
              // Esc first puts the value back; only a second one leaves Settings.
              event.stopPropagation()
              setDraft(null)
              setError(null)
            }
          }}
          className={cn(
            'h-7.5 rounded-md bg-card px-2.5 text-[12px] text-subtle-foreground outline-none placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring',
            mono && 'font-mono',
            error !== null && 'ring-1 ring-destructive focus-visible:ring-destructive',
            className,
          )}
        />
        {unit?.after && (
          <span className="font-mono text-[12px] text-muted-foreground">{unit.after}</span>
        )}
      </span>
      {error !== null && (
        <span role="alert" className="max-w-80 text-right text-[12px] text-destructive">
          {error}
        </span>
      )}
    </span>
  )
}

/** A setting picked from a few named options. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <Select
      value={value}
      items={options}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next)
        if (chosen) onChange(chosen.value)
      }}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
