import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Field as FieldRoot, FieldError, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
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
    <ScrollArea className="h-full">
      <div className="px-[clamp(20px,4vw,48px)] pt-6.5 pb-10">
        <div className="mx-auto w-full max-w-[720px]">
          <h2 className="mb-1 text-[20px] font-medium tracking-[-0.02em]">{title}</h2>
          {lead ? <p className="mb-5 text-subtle-foreground">{lead}</p> : <div className="h-4" />}
          {children}
        </div>
      </div>
    </ScrollArea>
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
    <FieldSet className="mb-6 gap-0">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3">
        <FieldLegend variant="label" className="mb-0 text-muted-foreground">
          {title}
        </FieldLegend>
        {action}
      </div>
      <ItemGroup className="gap-px overflow-hidden rounded-xl">{children}</ItemGroup>
      {detail && <p className="mt-2 text-[12px] text-muted-foreground">{detail}</p>}
    </FieldSet>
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
  render,
}: {
  id?: string | undefined
  title: ReactNode
  detail?: ReactNode
  children?: ReactNode
  className?: string
  /** The whole row as something else, such as a button that opens it. */
  render?: ReactElement
}) {
  const flash = useSettings((state) =>
    id !== undefined && state.flash?.row === id ? state.flash.at : null,
  )
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (flash !== null) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [flash])
  return (
    <Item
      ref={ref}
      render={render}
      data-setting={id}
      // A new key restarts the flash each time the row is found again.
      key={flash ?? undefined}
      className={cn(
        'min-h-13 flex-nowrap gap-3.5 rounded-none border-0 bg-raised px-3.5 py-3 text-[13px]',
        flash !== null && 'animate-row-flash',
        className,
      )}
    >
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle className="line-clamp-none text-[13px] font-normal text-foreground">
          {title}
        </ItemTitle>
        {detail && (
          <ItemDescription className="line-clamp-none text-[12px]">{detail}</ItemDescription>
        )}
      </ItemContent>
      {children && <ItemActions className="gap-3.5">{children}</ItemActions>}
    </Item>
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
        <Spinner className="text-faint motion-reduce:animate-none" />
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
    <FieldRoot className="w-auto items-end gap-1 *:w-auto">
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
        <Input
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
            'w-auto border-0 bg-card px-2.5 py-0 text-[12px] text-subtle-foreground placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring',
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
        <FieldError className="max-w-80 text-right text-[12px]">{error}</FieldError>
      )}
    </FieldRoot>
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
