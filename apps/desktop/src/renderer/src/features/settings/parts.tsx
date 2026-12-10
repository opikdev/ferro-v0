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
      <div className="flex flex-col gap-px overflow-hidden rounded-xl">{children}</div>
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
        'h-7.5 rounded-md bg-card px-2.5 font-mono text-[12px] text-subtle-foreground outline-none placeholder:text-faint',
        className,
      )}
    />
  )
}
