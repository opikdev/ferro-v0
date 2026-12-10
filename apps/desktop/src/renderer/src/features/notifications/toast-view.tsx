import { Button } from '@/components/ui/button'
import { openThread } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { attention } from './notes'
import { dismissToast, useToast } from './store'

/** The latest thread that needs you, in the bottom-right corner until you open it. */
export function ToastView() {
  const toast = useToast((state) => state.toast)
  if (!toast) return null
  return (
    <output className="fixed right-4 bottom-4 z-30 grid w-[330px] animate-in grid-cols-[auto_1fr_auto] items-start gap-2.5 rounded-xl bg-raised px-3.5 py-3 shadow-[0_16px_40px_rgba(0,0,0,0.45),inset_0_0_0_1px_var(--border)] duration-250 ease-out-quint fade-in slide-in-from-bottom-3 motion-reduce:animate-none">
      <span
        className={cn(
          'mt-1.5 size-1.75 rounded-full',
          attention(toast.kind) ? 'bg-attention' : 'bg-progress',
        )}
      />
      <div className="min-w-0">
        <div className="truncate font-medium">{toast.title}</div>
        <div className="line-clamp-2 text-[12.5px] text-subtle-foreground">{toast.text}</div>
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          dismissToast()
          openThread(toast.thread)
        }}
      >
        Open
      </Button>
    </output>
  )
}
