import type { Project } from '@ferro/protocol'
import { Copy01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldLegend, FieldSet } from '@/components/ui/field'
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from '@/components/ui/item'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useFetched } from '@/features/daemon/use-fetched'
import { attempt } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { compareSetup, type ItemStatus, type SetupItem } from './setup-diff'

const STATUS: Record<ItemStatus, { label: string; tone: 'attention' | 'neutral' | 'destructive' }> =
  {
    new: { label: 'New', tone: 'attention' },
    changed: { label: 'Changed', tone: 'attention' },
    same: { label: 'Same', tone: 'neutral' },
    removed: { label: 'Removed', tone: 'destructive' },
  }

/** Everything the project runs, in full, with what changed since the user last trusted it. */
export function TrustReviewDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const review = useFetched(
    open ? project.id : null,
    () => window.ferro.request('project.review', { project: project.id }),
    project.trust === 'trusted' ? 1 : 0,
  )
  const trust = async (trusted: boolean) => {
    await attempt(() => window.ferro.request('project.setTrust', { project: project.id, trusted }))
    onOpenChange(false)
  }
  const groups =
    review.state === 'ready' ? compareSetup(review.value.current, review.value.trusted) : []
  const trusted = project.trust === 'trusted'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-1/2 left-1/2 flex max-h-[85vh] w-[min(640px,92vw)] -translate-1/2 flex-col gap-3 p-5"
      >
        <DialogHeader className="gap-3">
          <DialogTitle>What {project.name} runs</DialogTitle>
          <DialogDescription className="text-[12.5px]">
            These run with your permissions when agents work in this project. Trust them only if you
            know what they do.
          </DialogDescription>
        </DialogHeader>
        <ScrollArea className="-mx-1 min-h-0 flex-1 px-1">
          <div className="flex flex-col gap-4">
            {review.state === 'loading' && <p className="text-muted-foreground">Reading…</p>}
            {review.state === 'failed' && <p className="text-destructive">{review.message}</p>}
            {review.state === 'ready' && groups.length === 0 && (
              <p className="text-muted-foreground">It runs nothing of its own.</p>
            )}
            {groups.map((group) => (
              <FieldSet key={group.title} className="gap-0">
                <FieldLegend variant="label" className="mb-1.5 text-muted-foreground">
                  {group.title}
                </FieldLegend>
                <ItemGroup className="gap-px overflow-hidden rounded-xl">
                  {group.items.map((item) => (
                    <ReviewItem key={`${item.key}:${item.status}`} item={item} />
                  ))}
                </ItemGroup>
              </FieldSet>
            ))}
          </div>
        </ScrollArea>
        <DialogFooter className="pt-1">
          {trusted ? (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button variant="secondary" onClick={() => void trust(false)}>
                Stop trusting
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Not now
              </Button>
              <Button
                disabled={review.state !== 'ready' || groups.length === 0}
                onClick={() => void trust(true)}
              >
                Trust these
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReviewItem({ item }: { item: SetupItem }) {
  const status = STATUS[item.status]
  const removed = item.status === 'removed'
  return (
    <Item className="gap-y-0 rounded-none border-0 bg-card px-3.5 py-2.5">
      <ItemContent className={cn('min-w-0 flex-row items-center gap-2')}>
        <ItemTitle
          className={cn(
            'line-clamp-none block min-w-0 flex-1 truncate text-[13px] font-normal',
            removed && 'text-muted-foreground line-through',
          )}
        >
          {item.name}
        </ItemTitle>
        <span className="truncate font-mono text-[11.5px] text-faint">{item.source}</span>
      </ItemContent>
      <ItemActions className="gap-2">
        <Badge tone={status.tone}>{status.label}</Badge>
        {!removed && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Copy ${item.name}`}
            onClick={() => void window.ferro.copyText(item.text)}
          >
            <Icon icon={Copy01Icon} />
          </Button>
        )}
      </ItemActions>
      {item.before !== null && (
        <pre className="mt-1.5 max-h-40 basis-full overflow-auto font-mono text-[11.5px] leading-[1.5] break-words whitespace-pre-wrap text-destructive">
          − {item.before}
        </pre>
      )}
      {!removed && item.text !== item.name && (
        <pre
          className={cn(
            'mt-1.5 max-h-40 basis-full overflow-auto font-mono text-[11.5px] leading-[1.5] break-words whitespace-pre-wrap',
            item.before === null ? 'text-subtle-foreground' : 'text-progress',
          )}
        >
          {item.before === null ? item.text : `+ ${item.text}`}
        </pre>
      )}
    </Item>
  )
}
