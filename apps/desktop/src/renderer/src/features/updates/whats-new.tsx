import { create } from 'zustand'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { toast } from '@/components/ui/toast'

import type { WhatsNew } from '../../../../shared/api'

/** Long enough to read the note and reach for its action. */
const NOTE_MS = 15_000

const useWhatsNew = create<{ shown: WhatsNew | null }>()(() => ({ shown: null }))

/** Once, right after an update installed: says so, with the release notes a click away. */
export async function tellWhatsNew(): Promise<void> {
  const news = await window.ferro.updates.whatsNew()
  if (news === null) return
  await window.ferro.updates.whatsNewSeen()
  toast.add({
    type: 'info',
    title: `Ferro updated to ${news.version}`,
    timeout: NOTE_MS,
    ...(news.notes !== '' && {
      actionProps: {
        children: "What's new",
        onClick: () => useWhatsNew.setState({ shown: news }),
      },
    }),
  })
}

/** The release notes of the version that just installed. */
export function WhatsNewDialog() {
  const shown = useWhatsNew((state) => state.shown)
  const close = () => useWhatsNew.setState({ shown: null })

  return (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="top-1/2 left-1/2 flex max-h-[70vh] w-120 -translate-1/2 flex-col gap-3 p-5"
      >
        <DialogHeader>
          <DialogTitle>What's new in {shown?.version}</DialogTitle>
        </DialogHeader>
        <ScrollArea className="min-h-0 flex-1">
          <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-subtle-foreground">
            {shown?.notes}
          </p>
        </ScrollArea>
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
