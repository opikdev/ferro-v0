import type { FileContent, Thread, WorktreeFile } from '@ferro/protocol'
import { ArrowLeft01Icon, MoreHorizontalIcon, TextWrapIcon } from '@hugeicons/core-free-icons'
import { type ReactNode, useEffect, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { showChange } from '@/features/changes/selection'
import { useKeys } from '@/features/commands/use-keymap'
import { useEditors } from '@/features/sidebar/editors'
import { Markdown } from '@/features/threads/markdown'
import { cn } from '@/lib/utils'

import { EDITORS } from '../../../../shared/api'
import { formatChord } from '../../../../shared/commands'
import { bytes } from './bytes'
import { CodeView } from './code-view'
import { askAbout, fullPath } from './file-actions'
import { FileIcon } from './file-icon'
import { FileMenuItems, useCloseThen } from './file-menu-items'
import { STATUS } from './file-status'
import { type FilesPlace, pickLines, setRenderMarkdown, toggleWrap, useFiles } from './store'
import { useFile } from './use-files'

/** A read this quick shows no placeholder, so a fast switch doesn't flash one. */
const QUIET_MS = 200
const MARKDOWN = /\.(md|mdx|markdown)$/i

const VIEWS = [
  { value: 'preview', label: 'Preview' },
  { value: 'code', label: 'Code' },
] as const

interface FilePaneProps {
  thread: Thread
  file: WorktreeFile
  place: FilesPlace
  version: number
  onBack: () => void
}

/** The open file: where it is, what can be done with it, and what it holds. */
export function FilePane({ thread, file, place, version, onBack }: FilePaneProps) {
  const [retries, setRetries] = useState(0)
  const deleted = file.status === 'deleted'
  const content = useFile(thread.id, deleted ? null : file.path, version + retries)
  const wrap = useFiles((state) => state.wrap)
  const renderMarkdown = useFiles((state) => state.renderMarkdown)
  const [menuOpen, setMenuOpen] = useState(false)
  const closing = useCloseThen(() => setMenuOpen(false))
  const name = file.path.split('/').at(-1) ?? file.path
  const folders = file.path.split('/').slice(0, -1)
  const ready = content.state === 'ready' ? content.value : null
  const text = ready?.type === 'text' ? ready : null
  const markdown = text !== null && MARKDOWN.test(name) && text.text !== ''
  const showsCode = text !== null && text.text !== '' && !(markdown && renderMarkdown)
  const [wrapKeys] = useKeys('toggleWrap')

  return (
    <section aria-label={file.path} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-8 flex-none items-center gap-0.5 pr-1.5 pl-1 text-[12.5px] @min-[560px]:pl-1.5">
        <IconAction
          icon={ArrowLeft01Icon}
          label="Back to the files"
          onClick={onBack}
          className="@min-[560px]:hidden"
        />
        <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-1 text-muted-foreground">
          <Breadcrumb className="min-w-0">
            <BreadcrumbList className="flex-nowrap gap-1">
              {folders.length > 0 && (
                <>
                  {/* Long paths give way from the left, keeping the folders nearest the file; a narrow card shows the name alone. */}
                  <BreadcrumbItem className="hidden min-w-0 shrink-[100] @min-[400px]:inline-flex">
                    <span title={folders.join('/')} className="truncate [direction:rtl]">
                      <bdi>{folders.join(' / ')}</bdi>
                    </span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden flex-none text-faint @min-[400px]:inline [&>svg]:hidden">
                    /
                  </BreadcrumbSeparator>
                </>
              )}
              <BreadcrumbItem className="min-w-0 gap-1.5">
                <BreadcrumbPage className="flex min-w-0 items-center gap-1.5">
                  <FileIcon name={name} className="size-3.5" />
                  <span className={cn('truncate', deleted && 'line-through')}>{name}</span>
                </BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          {file.status && (
            <span
              className={cn(
                'ml-1.5 hidden flex-none text-[12px] @min-[480px]:inline',
                STATUS[file.status].color,
              )}
            >
              {STATUS[file.status].label}
            </span>
          )}
        </span>
        {file.status && !deleted && (
          <Button size="pick" variant="ghost" onClick={() => showChange(thread.id, file.path)}>
            Diff
          </Button>
        )}
        {markdown && (
          <ToggleGroup
            aria-label="Show the Markdown as"
            value={[renderMarkdown ? 'preview' : 'code']}
            onValueChange={(pressed) => {
              // Pressing the chosen segment again would leave none chosen.
              const next = VIEWS.find((view) => pressed.includes(view.value))
              if (next) setRenderMarkdown(next.value === 'preview')
            }}
          >
            {VIEWS.map((view) => (
              <ToggleGroupItem key={view.value} value={view.value}>
                {view.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {showsCode && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  aria-label="Wrap long lines"
                  pressed={wrap}
                  onPressedChange={toggleWrap}
                  className="size-7 min-w-0 px-0 font-normal text-faint aria-pressed:text-foreground"
                />
              }
            >
              <Icon icon={TextWrapIcon} />
            </TooltipTrigger>
            <TooltipContent>
              Wrap long lines
              {wrapKeys && (
                <span className="ml-2 text-muted-foreground">{formatChord(wrapKeys)}</span>
              )}
            </TooltipContent>
          </Tooltip>
        )}
        <DropdownMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onOpenChangeComplete={closing.onOpenChangeComplete}
        >
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" aria-label={`More for ${name}`} />}
          >
            <Icon icon={MoreHorizontalIcon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <FileMenuItems
              thread={thread}
              target={{ path: file.path, folder: false, status: file.status }}
              line={place.lines?.start}
              onDone={closing.done}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="mx-1.5 mb-1.5 flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          key={file.path}
          data-slot="file-scroll"
          className="min-h-0 flex-1 animate-in overflow-auto duration-100 fade-in motion-reduce:animate-none"
        >
          {deleted ? (
            <Note
              title="This file is deleted in the worktree"
              action={
                <Button
                  size="pick"
                  variant="secondary"
                  onClick={() => showChange(thread.id, file.path)}
                >
                  Show diff
                </Button>
              }
            />
          ) : content.state === 'loading' ? (
            <Reading />
          ) : content.state === 'failed' ? (
            <Note
              title={`Couldn't read ${name}`}
              detail={content.message}
              action={
                <Button size="pick" variant="secondary" onClick={() => setRetries((n) => n + 1)}>
                  Try again
                </Button>
              }
            />
          ) : (
            <Body
              thread={thread}
              path={file.path}
              content={content.value}
              place={place}
              wrap={wrap}
            />
          )}
        </div>
      </div>
    </section>
  )
}

function Body({
  thread,
  path,
  content,
  place,
  wrap,
}: {
  thread: Thread
  path: string
  content: FileContent
  place: FilesPlace
  wrap: boolean
}) {
  const renderMarkdown = useFiles((state) => state.renderMarkdown)
  const editors = useEditors()
  const name = path.split('/').at(-1) ?? path
  const full = fullPath(thread, path)

  if (content.type === 'binary') {
    return (
      <Note
        icon={<FileIcon name={name} className="size-6" />}
        title={`${name} · ${bytes(content.size)}`}
        detail="This file can't be shown here."
        action={
          <>
            <Button
              size="pick"
              variant="secondary"
              onClick={() => void window.ferro.openPath(full)}
            >
              Open in default app
            </Button>
            <Button size="pick" variant="ghost" onClick={() => void window.ferro.revealPath(full)}>
              Reveal in Finder
            </Button>
          </>
        }
      />
    )
  }
  if (content.type === 'image') return <ImageView path={path} image={content} />
  if (content.text === '') return <Note title="This file is empty" />
  if (MARKDOWN.test(name) && renderMarkdown) {
    return (
      <div className="mx-auto max-w-[72ch] px-6 py-5 text-[13.5px] leading-[1.6]">
        <Markdown text={content.text} />
      </div>
    )
  }
  const editor = editors[0]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <CodeView
        path={path}
        text={content.text}
        wrap={wrap}
        lines={place.lines}
        onPick={(lines) => pickLines(thread.id, lines)}
        onAsk={(lines, code) => {
          askAbout(thread.id, path, lines, code)
          pickLines(thread.id, null)
        }}
        className="flex-1"
      />
      {content.truncated && (
        <div className="flex flex-none items-center gap-3 border-t border-border px-4 py-3 text-[12.5px] text-muted-foreground">
          Showing the first {bytes(new TextEncoder().encode(content.text).length)} of{' '}
          {bytes(content.size)}.
          <Button
            size="pick"
            variant="secondary"
            onClick={() =>
              void (editor ? window.ferro.openInEditor(editor, full) : window.ferro.openPath(full))
            }
          >
            {editor ? `Open in ${EDITORS[editor].name}` : 'Open in default app'}
          </Button>
        </div>
      )}
    </div>
  )
}

/** Fits the pane, or shows at its own size; a click switches. Its checks show transparency. */
function ImageView({
  path,
  image,
}: {
  path: string
  image: Extract<FileContent, { type: 'image' }>
}) {
  const [actual, setActual] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  return (
    <figure className="flex min-h-full flex-col items-center justify-center gap-3 p-6">
      <Button
        variant="ghost"
        aria-label={actual ? 'Fit to the pane' : 'Show at actual size'}
        onClick={() => setActual(!actual)}
        className={cn(
          'h-auto rounded-none bg-[conic-gradient(#1b1b1a_0_25%,#151514_0_50%,#1b1b1a_0_75%,#151514_0)] bg-size-[16px_16px] p-0 hover:bg-transparent',
          actual ? 'cursor-zoom-out' : 'max-h-[calc(100%-2rem)] max-w-full cursor-zoom-in',
        )}
      >
        <img
          src={`data:${image.mime};base64,${image.data}`}
          alt={path}
          onLoad={(event) =>
            setSize({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
          }
          className={cn('block', !actual && 'max-h-[60vh] max-w-full object-contain')}
        />
      </Button>
      <figcaption className="text-[12px] text-muted-foreground tabular-nums">
        {size && `${size.width} × ${size.height} · `}
        {bytes(image.size)}
      </figcaption>
    </figure>
  )
}

/** Placeholder lines, shown only once a read takes long enough to notice. */
function Reading() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), QUIET_MS)
    return () => clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <div className="flex flex-col gap-2 p-4 opacity-40">
      <span className="sr-only">Reading the file…</span>
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-3 w-3/5" />
    </div>
  )
}

function Note({
  icon,
  title,
  detail,
  action,
}: {
  icon?: ReactNode
  title: string
  detail?: string
  action?: ReactNode
}) {
  return (
    <Empty className="min-h-full flex-none gap-1 p-6">
      {icon && <EmptyMedia>{icon}</EmptyMedia>}
      <EmptyHeader className="max-w-none gap-1">
        <EmptyTitle>{title}</EmptyTitle>
        {detail && <EmptyDescription>{detail}</EmptyDescription>}
      </EmptyHeader>
      {action && (
        <EmptyContent className="mt-3 flex-none flex-nowrap gap-1.5">{action}</EmptyContent>
      )}
    </Empty>
  )
}
