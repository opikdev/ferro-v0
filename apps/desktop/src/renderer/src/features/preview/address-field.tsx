import { Globe02Icon } from '@hugeicons/core-free-icons'
import { type Ref, useImperativeHandle, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { cn } from '@/lib/utils'

import { readAddress, shownAddress } from '../../../../shared/preview'
import { useBrowserPrefs } from './prefs'

export interface AddressFieldHandle {
  /** Focuses the field with its text selected, as ⌘L does in a browser. */
  focus: () => void
}

/**
 * The page's address, as `localhost:5173/login`. Click or ⌘L to type another: a path stays on
 * the same site, a bare host gets its scheme, and words are searched for.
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
  onGo: (address: string) => void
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
    <InputGroup
      className={cn(
        'h-6 w-auto min-w-0 flex-1 rounded-md border-0 bg-card text-[12px] text-subtle-foreground duration-500 focus-within:ring-1 focus-within:ring-ring dark:bg-card',
        flash && 'bg-progress-tint text-progress dark:bg-progress-tint',
      )}
    >
      <InputGroupAddon className="pl-2.5">
        <Icon icon={Globe02Icon} size="sm" className="text-muted-foreground" />
      </InputGroupAddon>
      <InputGroupInput
        ref={field}
        aria-label="Address"
        placeholder="Search or type an address"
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
            const address = readAddress(typed, url, useBrowserPrefs.getState().searchEngine)
            if (!address) return
            event.preventDefault()
            onGo(address)
            setTyped(null)
            onLeave()
          }
        }}
        className="h-auto truncate px-0 py-0 pr-2.5 font-mono text-[12px] tracking-normal text-inherit"
      />
    </InputGroup>
  )
}
