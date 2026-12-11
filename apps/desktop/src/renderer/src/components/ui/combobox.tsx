import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import { Search01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createContext, type ReactNode, use, useMemo, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { ITEM, MENU_POPUP } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

/** What the search field holds, so the content can offer to clear it. */
const QueryContext = createContext<{ query: string; clear: () => void }>({
  query: '',
  clear: () => {},
})

/** A list to pick one from, with a search field at its top; it looks like the app's menus. */
function Combobox<Value, Multiple extends boolean | undefined = false, Item = Value>({
  onInputValueChange,
  ...props
}: ComboboxPrimitive.Root.Props<Value, Multiple, Item>) {
  const [query, setQuery] = useState('')
  const field = useMemo(() => ({ query, clear: () => setQuery('') }), [query])
  return (
    <QueryContext value={field}>
      <ComboboxPrimitive.Root
        inputValue={query}
        onInputValueChange={(next, details) => {
          setQuery(next)
          onInputValueChange?.(next, details)
        }}
        {...props}
      />
    </QueryContext>
  )
}

function ComboboxTrigger({ ...props }: ComboboxPrimitive.Trigger.Props) {
  return <ComboboxPrimitive.Trigger data-slot="combobox-trigger" {...props} />
}

function ComboboxContent({
  align = 'start',
  side = 'bottom',
  sideOffset = 4,
  placeholder,
  className,
  children,
  ...props
}: ComboboxPrimitive.Popup.Props &
  Pick<ComboboxPrimitive.Positioner.Props, 'align' | 'side' | 'sideOffset'> & {
    /** What the search field says while empty. */
    placeholder: string
  }) {
  const { query, clear } = use(QueryContext)
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner
        className="isolate z-popover outline-none"
        align={align}
        side={side}
        sideOffset={sideOffset}
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className={cn(MENU_POPUP, 'flex w-72 flex-col overflow-y-hidden', className)}
          {...props}
        >
          <div className="flex h-8 flex-none items-center gap-2 border-b border-border px-2.5 pb-1 text-muted-foreground">
            <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={1.5} />
            <ComboboxPrimitive.Input
              placeholder={placeholder}
              className="h-7 min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-faint"
            />
            {query !== '' && <ClearButton onClear={clear} className="-mr-1" />}
          </div>
          {children}
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  )
}

function ComboboxList({ className, ...props }: ComboboxPrimitive.List.Props) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={cn('max-h-72 overflow-y-auto pt-1 empty:hidden', className)}
      {...props}
    />
  )
}

function ComboboxItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item data-slot="combobox-item" className={cn(ITEM, className)} {...props}>
      {children}
      <ComboboxPrimitive.ItemIndicator className="ml-auto">
        <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={1.5} />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  )
}

/** Says why the list is empty, as when nothing matches the search. */
function ComboboxEmpty({ children }: { children: ReactNode }) {
  return (
    <ComboboxPrimitive.Empty className="px-2.5 py-2 text-[12.5px] text-muted-foreground empty:hidden">
      {children}
    </ComboboxPrimitive.Empty>
  )
}

export { Combobox, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxList, ComboboxTrigger }
