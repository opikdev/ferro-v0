import type { Thread, WorktreeFile } from '@ferro/protocol'
import { ArrowRight01Icon, ChevronsDownUpIcon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { ClearButton } from '@/components/clear-button'
import { Icon, IconAction } from '@/components/icon'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Field, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { FileIcon } from './file-icon'
import { FileMenuItems, type MenuTarget, useCloseThen } from './file-menu-items'
import { StatusMark } from './file-status'
import {
  allFolders,
  ancestors,
  changedFolders,
  type Entry,
  fileTree,
  visibleRows,
} from './file-tree'
import { type Match, rankPaths } from './fuzzy'
import { type FilesPlace, setChangedOnly, setFolders } from './store'

/** The prototype's `.tr` row. */
const ROW_PX = 26
const INDENT_PX = 14
const ROW_INSET_PX = 6
/** Rows drawn past each edge of the view, so a quick scroll doesn't show blanks. */
const OVERSCAN = 12
/** Past this many matches the list stops, as more would only bury the right one. */
const MAX_MATCHES = 200
/** Letters typed this close together jump to a name starting with all of them. */
const TYPE_AHEAD_MS = 300

/** A row of the tree or of the matches, as the keyboard and the menu see it. */
interface ListRow {
  path: string
  name: string
  depth: number
  parent: string | null
  entry: Entry | null
  match: Match | null
  status: WorktreeFile['status']
}

interface FileTreeViewProps {
  thread: Thread
  files: readonly WorktreeFile[]
  place: FilesPlace
  /** Says why there's no tree yet, such as while the worktree is read. */
  note: string | null
  onOpen: (path: string) => void
  search: RefObject<HTMLInputElement | null>
}

/** The worktree as a tree to walk with the keyboard, and a field that finds a file by name. */
export function FileTreeView({ thread, files, place, note, onOpen, search }: FileTreeViewProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<string | null>(place.opened)
  // A file opened from elsewhere, such as a link in the thread, becomes the active row.
  const [seenOpened, setSeenOpened] = useState(place.opened)
  if (place.opened !== seenOpened) {
    setSeenOpened(place.opened)
    if (place.opened) setActive(place.opened)
  }
  const [menu, setMenu] = useState<MenuTarget | null>(null)
  const closing = useCloseThen(() => setMenu(null))
  const typed = useRef({ text: '', at: 0 })
  const tree = useRef<HTMLDivElement>(null)
  const id = useId()

  const changed = files.filter((file) => file.status !== null)
  const shown = place.changedOnly && changed.length > 0 ? changed : files
  const entries = fileTree(shown)
  const open = new Set(
    place.changedOnly
      ? allFolders(entries)
      : (place.folders ?? [
          ...changedFolders(entries),
          ...(place.opened ? ancestors(place.opened) : []),
        ]),
  )
  const matches = query.trim()
    ? rankPaths(
        shown.map((file) => file.path),
        query,
      )
    : []
  const statuses = new Map(shown.map((file) => [file.path, file.status]))
  const rows: ListRow[] = query.trim()
    ? matches.slice(0, MAX_MATCHES).map((match) => {
        const slash = match.path.lastIndexOf('/')
        return {
          path: match.path,
          name: match.path.slice(slash + 1),
          depth: 0,
          parent: null,
          entry: null,
          match,
          status: statuses.get(match.path) ?? null,
        }
      })
    : visibleRows(entries, open).map(({ entry, depth, parent }) => ({
        path: entry.path,
        name: entry.name,
        depth,
        parent,
        entry,
        match: null,
        status: entry.type === 'file' ? entry.status : null,
      }))
  const activeIndex = rows.findIndex((row) => row.path === active)
  const view = useViewport(tree)
  const first = Math.max(0, Math.floor(view.top / ROW_PX) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW_PX) + OVERSCAN)

  // The active row stays in view as the keys move it.
  useLayoutEffect(() => {
    const box = tree.current
    if (!box || activeIndex === -1) return
    const top = activeIndex * ROW_PX
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + ROW_PX > box.scrollTop + box.clientHeight) {
      box.scrollTop = top + ROW_PX - box.clientHeight
    }
  }, [activeIndex])

  const toggle = (path: string, deep = false) => {
    const next = new Set(open)
    const folder = rows.find((row) => row.path === path)?.entry
    const inside = deep && folder?.type === 'folder' ? allFolders(folder.children) : []
    if (next.has(path)) for (const each of [path, ...inside]) next.delete(each)
    else for (const each of [path, ...inside]) next.add(each)
    setFolders(thread.id, [...next])
  }

  const choose = (row: ListRow, deep = false) => {
    setActive(row.path)
    if (row.entry?.type === 'folder') toggle(row.path, deep)
    else onOpen(row.path)
  }

  const move = (index: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, index))]
    if (row) setActive(row.path)
  }

  const onTreeKey = (event: KeyboardEvent) => {
    const row = rows[activeIndex]
    const page = Math.max(1, Math.floor(view.height / ROW_PX) - 1)
    const folder = row?.entry?.type === 'folder' ? row.entry : null
    const handled = (() => {
      switch (event.key) {
        case 'ArrowDown':
          move(activeIndex + 1)
          return true
        case 'ArrowUp':
          move(activeIndex === -1 ? rows.length - 1 : activeIndex - 1)
          return true
        case 'Home':
          move(0)
          return true
        case 'End':
          move(rows.length - 1)
          return true
        case 'PageDown':
          move(activeIndex + page)
          return true
        case 'PageUp':
          move(activeIndex - page)
          return true
        case 'ArrowRight':
          if (folder && !open.has(folder.path)) toggle(folder.path)
          else if (folder) move(activeIndex + 1)
          return true
        case 'ArrowLeft':
          if (folder && open.has(folder.path)) toggle(folder.path)
          else if (row?.parent) setActive(row.parent)
          return true
        case 'Enter':
        case ' ':
          if (row) choose(row, event.altKey)
          return true
        case '/':
          search.current?.focus()
          return true
        default:
          return typeAhead(event)
      }
    })()
    if (handled) event.preventDefault()
  }

  const typeAhead = (event: KeyboardEvent): boolean => {
    if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return false
    const now = event.timeStamp
    const text = now - typed.current.at < TYPE_AHEAD_MS ? typed.current.text + event.key : event.key
    typed.current = { text, at: now }
    const wanted = text.toLowerCase()
    // Past the active row first, then from the top, so the same letter steps through matches.
    const order = [...rows.slice(activeIndex + 1), ...rows.slice(0, activeIndex + 1)]
    const hit =
      text.length > 1 && rows[activeIndex]?.name.toLowerCase().startsWith(wanted)
        ? rows[activeIndex]
        : order.find((each) => each.name.toLowerCase().startsWith(wanted))
    if (hit) setActive(hit.path)
    return true
  }

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && rows.length > 0) {
      event.preventDefault()
      setActive(rows[0]?.path ?? null)
      tree.current?.focus()
    } else if (event.key === 'Enter' && rows[0]) {
      event.preventDefault()
      choose(rows[0])
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      if (query) setQuery('')
      else tree.current?.focus()
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-1.5 mb-1.5 flex flex-none items-center gap-0.5">
        <InputGroup className="h-7 min-w-0 flex-1 rounded-md border-0 bg-raised focus-within:ring-1 focus-within:ring-ring dark:bg-raised">
          <InputGroupAddon>
            <Icon icon={Search01Icon} />
          </InputGroupAddon>
          <InputGroupInput
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Find a file"
            aria-label="Find a file"
            aria-controls={`${id}-tree`}
            className="h-auto px-0 py-0 pr-2 text-[12.5px]"
          />
          {query !== '' && (
            <InputGroupAddon align="inline-end" className="py-0 has-[>button]:mr-[-0.25rem]">
              <ClearButton onClear={() => setQuery('')} />
            </InputGroupAddon>
          )}
        </InputGroup>
        {!query && !place.changedOnly && open.size > 0 && (
          <IconAction
            icon={ChevronsDownUpIcon}
            label="Collapse all folders"
            onClick={() => setFolders(thread.id, [])}
          />
        )}
      </div>
      <ContextMenu
        open={menu !== null}
        onOpenChange={(opened) => !opened && setMenu(null)}
        onOpenChangeComplete={closing.onOpenChangeComplete}
      >
        <ContextMenuTrigger
          render={
            <div
              ref={tree}
              id={`${id}-tree`}
              role="tree"
              tabIndex={0}
              aria-label={query ? 'Matching files' : 'Files'}
              aria-activedescendant={activeIndex === -1 ? undefined : `${id}-${activeIndex}`}
              onKeyDown={onTreeKey}
              onFocus={() => {
                if (activeIndex === -1 && rows[0]) setActive(rows[0].path)
              }}
              onContextMenu={(event) => {
                const target =
                  event.target instanceof Element
                    ? event.target.closest<HTMLElement>('[data-path]')
                    : null
                const row = rows.find((each) => each.path === target?.dataset.path)
                if (!row) {
                  event.preventDefault()
                  return
                }
                setActive(row.path)
                setMenu({
                  path: row.path,
                  folder: row.entry?.type === 'folder',
                  status: row.status,
                })
              }}
              className="relative min-h-0 flex-1 overflow-auto px-1.5 pb-1.5 text-[12.5px] outline-none"
            />
          }
        >
          {note && <Quiet>{note}</Quiet>}
          {!note && query.trim() && rows.length === 0 && (
            <Quiet>{`No file matches “${query.trim()}”`}</Quiet>
          )}
          <div style={{ height: rows.length * ROW_PX }} className="relative">
            {rows.slice(first, last).map((row, offset) => {
              const index = first + offset
              const folder = row.entry?.type === 'folder' ? row.entry : null
              const expanded = folder ? open.has(folder.path) : undefined
              return (
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- The tree's own keys act on the active row.
                <div
                  key={row.path}
                  id={`${id}-${index}`}
                  role="treeitem"
                  tabIndex={-1}
                  aria-level={row.depth + 1}
                  aria-expanded={expanded}
                  aria-selected={row.path === place.opened}
                  data-path={row.path}
                  title={row.path}
                  onClick={(event) => {
                    tree.current?.focus()
                    choose(row, event.altKey)
                  }}
                  style={{ top: index * ROW_PX, paddingLeft: ROW_INSET_PX + row.depth * INDENT_PX }}
                  className={cn(
                    'absolute inset-x-0 flex h-6.5 cursor-default items-center gap-1.5 rounded-sm pr-1.5 whitespace-nowrap text-subtle-foreground hover:bg-hover',
                    row.path === place.opened && 'bg-raised text-foreground hover:bg-raised',
                    index === activeIndex &&
                      'in-focus-visible:ring-1 in-focus-visible:ring-ring in-focus-visible:ring-inset',
                    menu?.path === row.path && 'ring-1 ring-ring ring-inset',
                  )}
                >
                  {!query.trim() && (
                    <Icon
                      icon={ArrowRight01Icon}
                      size="xs"
                      className={cn(
                        'text-faint transition-transform duration-(--duration-fast) ease-out motion-reduce:transition-none',
                        !folder && 'invisible',
                        expanded && 'rotate-90',
                      )}
                    />
                  )}
                  <FileIcon
                    name={row.name.split('/').at(-1) ?? row.name}
                    folder={folder ? (expanded ? 'open' : 'closed') : undefined}
                  />
                  <RowName row={row} />
                  {row.status && <StatusMark status={row.status} />}
                  {folder?.changed && !expanded && (
                    <span
                      title="Holds changed files"
                      aria-label="Holds changed files"
                      className="mr-1 size-1.5 flex-none rounded-full bg-attention"
                    />
                  )}
                </div>
              )
            })}
          </div>
          {matches.length > MAX_MATCHES && (
            <p className="px-1.5 py-2 text-[12px] text-muted-foreground">
              Showing {MAX_MATCHES} of {matches.length}. Keep typing to narrow.
            </p>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menu && (
            <FileMenuItems thread={thread} target={menu} onDone={closing.done} menu="context" />
          )}
        </ContextMenuContent>
      </ContextMenu>
      {changed.length > 0 && (
        <Field orientation="horizontal" className="mx-1.5 mb-1.5 w-auto flex-none">
          <FieldLabel className="h-7 w-full items-center rounded-md px-1.5 text-[12px] font-normal text-muted-foreground hover:bg-hover">
            <Switch
              checked={place.changedOnly}
              onCheckedChange={(checked) => setChangedOnly(thread.id, checked)}
            />
            Changed only
            <span className="ml-auto tabular-nums">{changed.length} changed</span>
          </FieldLabel>
        </Field>
      )}
    </div>
  )
}

/** A row's name, its folder after it when it's a match, with the matched letters marked. */
function RowName({ row }: { row: ListRow }) {
  if (!row.match) {
    return (
      <span className={cn('min-w-0 flex-1 truncate', row.status === 'deleted' && 'line-through')}>
        {row.name}
      </span>
    )
  }
  const nameAt = row.path.length - row.name.length
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
      <span className={cn('flex-none', row.status === 'deleted' && 'line-through')}>
        <Marked text={row.name} from={nameAt} positions={row.match.positions} />
      </span>
      {nameAt > 0 && (
        <span className="min-w-0 truncate text-[12px] text-faint">
          <Marked text={row.path.slice(0, nameAt - 1)} from={0} positions={row.match.positions} />
        </span>
      )}
    </span>
  )
}

/** `text` with the characters at `positions` (counted from `from` in the whole path) marked. */
function Marked({ text, from, positions }: { text: string; from: number; positions: number[] }) {
  const marked = new Set(positions)
  const parts: { text: string; marked: boolean }[] = []
  // Indices count UTF-16 units, as the matcher's do.
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index)
    const on = marked.has(from + index)
    const last = parts.at(-1)
    if (last?.marked === on) last.text += char
    else parts.push({ text: char, marked: on })
  }
  return parts.map((part, index) =>
    part.marked ? (
      // oxlint-disable-next-line react/no-array-index-key -- Parts are rebuilt whole each time.
      <mark key={index} className="bg-transparent text-foreground underline underline-offset-2">
        {part.text}
      </mark>
    ) : (
      // oxlint-disable-next-line react/no-array-index-key -- Parts are rebuilt whole each time.
      <span key={index}>{part.text}</span>
    ),
  )
}

/** The scroll position and height of `box`, kept current as it scrolls and resizes. */
function useViewport(box: RefObject<HTMLElement | null>): { top: number; height: number } {
  const [view, setView] = useState({ top: 0, height: 0 })
  useEffect(() => {
    const element = box.current
    if (!element) return
    const read = () => setView({ top: element.scrollTop, height: element.clientHeight })
    read()
    element.addEventListener('scroll', read, { passive: true })
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => {
      element.removeEventListener('scroll', read)
      observer.disconnect()
    }
  }, [box])
  return view
}

function Quiet({ children }: { children: string }) {
  return (
    <Empty className="flex-none p-0 py-6">
      <EmptyDescription className="text-[13px]">{children}</EmptyDescription>
    </Empty>
  )
}
