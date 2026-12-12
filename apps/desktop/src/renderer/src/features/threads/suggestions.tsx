import type { IconSvgElement } from '@hugeicons/react'
import { useEffect, useRef } from 'react'

import { Icon } from '@/components/icon'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Item } from '@/components/ui/item'
import { FileIcon } from '@/features/files/file-icon'

/** One row of the menu that `@` and `/` open in the composer. */
export interface Suggestion {
  id: string
  label: string
  /** What goes after a command, such as `[pr]`. */
  hint?: string
  /** Quieter text after the label, such as a file's folder or what a command does. */
  detail?: string
  /** Left out where the label says what it is, as a command's `/` does. */
  icon?: IconSvgElement
  /** A file's name, drawn with its own icon in place of `icon`. */
  fileIcon?: string
  /** Right-aligned, such as "Changed" or where a command comes from. */
  tag?: string
  /** Replaces what was typed; `run` acts instead. */
  insert?: string
  run?: () => void
}

export const SUGGESTIONS_ID = 'composer-suggestions'

export function optionId(index: number): string {
  return `${SUGGESTIONS_ID}-${index}`
}

/**
 * The list above the composer. The caret stays in the box, which moves the highlight with the
 * keys and names it through `aria-activedescendant`.
 */
export function SuggestionList({
  items,
  highlight,
  label,
  empty,
  onHighlight,
  onPick,
}: {
  items: readonly Suggestion[]
  highlight: number
  label: string
  /** Said when nothing matches, so the menu doesn't vanish while the user is mid-word. */
  empty: string
  onHighlight: (index: number) => void
  onPick: (item: Suggestion) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector(`#${optionId(highlight)}`)?.scrollIntoView({ block: 'nearest' })
  }, [highlight])

  return (
    <div
      ref={list}
      id={SUGGESTIONS_ID}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native select can't drive a textarea's suggestions
      role="listbox"
      aria-label={label}
      className="absolute inset-x-0 bottom-full z-popover mb-2 max-h-[min(15rem,40vh)] overflow-y-auto rounded-xl bg-raised p-1 shadow-popover"
    >
      {items.length === 0 && (
        <Empty className="flex-none items-start p-0 px-2.5 py-1.5 text-left">
          <EmptyDescription>{empty}</EmptyDescription>
        </Empty>
      )}
      {items.map((item, index) => (
        // The textarea holds the focus and the keys; options are named by aria-activedescendant.
        <Item
          key={item.id}
          size="xs"
          id={optionId(index)}
          tabIndex={-1}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- see the listbox
          role="option"
          aria-selected={index === highlight}
          data-highlighted={index === highlight ? '' : undefined}
          // Keeps the caret in the box: a click picks without taking the focus.
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => onHighlight(index)}
          onClick={() => onPick(item)}
          className="min-h-7 flex-nowrap gap-2.5 rounded-md border-0 px-2.5 py-0 text-left text-subtle-foreground select-none data-highlighted:bg-hover data-highlighted:text-foreground [&_svg[data-icon-auto]]:size-4"
        >
          {item.fileIcon !== undefined && <FileIcon name={item.fileIcon} className="size-3.5" />}
          {item.icon && <Icon icon={item.icon} size="sm" />}
          <span className="shrink-0 text-foreground">{item.label}</span>
          {item.hint && <span className="max-w-40 shrink-0 truncate text-faint">{item.hint}</span>}
          {item.detail && <span className="min-w-0 flex-1 truncate">{item.detail}</span>}
          {item.tag && <span className="ml-auto pl-2 text-[11.5px] text-faint">{item.tag}</span>}
        </Item>
      ))}
    </div>
  )
}
