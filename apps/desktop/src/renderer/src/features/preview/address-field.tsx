import { Globe02Icon } from '@hugeicons/core-free-icons'
import { type Ref, useImperativeHandle, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { cn } from '@/lib/utils'

import { type Address, readAddress, shownAddress } from '../../../../shared/preview'

export interface AddressFieldHandle {
  /** Focuses the field with its text selected, as ⌘L does in a browser. */
  focus: () => void
}

/**
 * The page's address, as `localhost:5173/login`. Click or ⌘L to type another: a path stays on
 * the server, and a site elsewhere is offered to the browser.
 */
export function AddressField({
  url,
  flash,
  onGo,
  onLeave,
  handle,
}: {
  url: string | null
  /** Set when the server moved to another port and the page followed it. */
  flash: boolean
  onGo: (address: NonNullable<Address>) => void
  /** Hands focus back to the page, as Esc does. */
  onLeave: () => void
  handle?: Ref<AddressFieldHandle>
}) {
  const field = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState<string | null>(null)
  useImperativeHandle(handle, () => ({
    focus: () => {
      field.current?.focus()
      field.current?.select()
    },
  }))

  return (
    <label
      className={cn(
        'flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-card px-2.5 text-[12px] text-subtle-foreground transition-colors duration-500 focus-within:ring-1 focus-within:ring-ring',
        flash && 'bg-progress-tint text-progress',
      )}
    >
      <Icon icon={Globe02Icon} size="sm" className="text-muted-foreground" />
      <input
        ref={field}
        aria-label="Address"
        spellCheck={false}
        value={typed ?? (url === null ? '' : shownAddress(url))}
        onFocus={(event) => {
          setTyped(event.currentTarget.value)
          event.currentTarget.select()
        }}
        onBlur={() => setTyped(null)}
        onChange={(event) => setTyped(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            setTyped(null)
            onLeave()
          } else if (event.key === 'Enter' && typed !== null) {
            const address = readAddress(typed, url)
            if (!address) return
            event.preventDefault()
            onGo(address)
            setTyped(null)
            onLeave()
          }
        }}
        className="min-w-0 flex-1 truncate bg-transparent font-mono text-[12px] tracking-normal text-inherit outline-none"
      />
    </label>
  )
}
