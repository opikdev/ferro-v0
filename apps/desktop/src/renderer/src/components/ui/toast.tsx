import { Toast as ToastPrimitive } from '@base-ui/react/toast'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** What a toast is about; it picks the dot's colour. */
export type ToastTone = 'attention' | 'progress' | 'error' | 'info'

/** A button under a toast's text; running one closes the toast. */
export interface ToastAction {
  label: string
  primary?: boolean
  run: () => void
}

/** What a toast can carry besides its text: buttons to act right there. */
export interface ToastData {
  actions?: ToastAction[]
}

const toast = ToastPrimitive.createToastManager<ToastData>()

const DOT: Record<ToastTone, string> = {
  attention: 'bg-attention',
  progress: 'bg-progress',
  error: 'bg-destructive',
  info: 'bg-subtle-foreground',
}

function isTone(type: string | undefined): type is ToastTone {
  return type !== undefined && type in DOT
}

/** The prototype's `.toast`, stacked by Base UI: the newest in front, the rest peeking behind. */
function Toast({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        'group/toast pointer-events-auto absolute right-0 bottom-0 z-[calc(1000-var(--toast-index))] w-full origin-bottom rounded-2xl bg-raised shadow-toast select-none',
        '[--gap:0.5rem] [--height:var(--toast-frontmost-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset-y)*-1+calc(var(--toast-index)*var(--gap)*-1))] [--peek:0.5rem] [--scale:calc(max(0,1-(var(--toast-index)*0.05)))] [--shrink:calc(1-var(--scale))]',
        'h-(--height) [transform:translateY(calc(0px-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))] [transition:transform_250ms_var(--ease-out-quint),opacity_250ms,height_150ms]',
        "after:absolute after:top-full after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
        'data-expanded:h-(--toast-height) data-expanded:[transform:translateY(var(--offset-y))]',
        'data-ending-style:opacity-0 data-limited:opacity-0 data-starting-style:[transform:translateY(12px)] data-starting-style:opacity-0',
        className,
      )}
      {...props}
    />
  )
}

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager<ToastData>()
  return toasts.map((item) => (
    <Toast key={item.id} toast={item}>
      <ToastPrimitive.Content className="grid h-full grid-cols-[auto_1fr_auto] items-start gap-2.5 overflow-hidden px-3.5 py-3 transition-opacity duration-250 data-behind:opacity-0 data-expanded:opacity-100">
        <span
          aria-hidden
          className={cn(
            'mt-1.75 size-1.75 rounded-full',
            DOT[isTone(item.type) ? item.type : 'info'],
          )}
        />
        <div className="min-w-0">
          <ToastPrimitive.Title className="truncate font-medium" />
          <ToastPrimitive.Description className="line-clamp-3 text-[12.5px] break-words text-subtle-foreground select-text" />
          {item.data?.actions && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {item.data.actions.map((action) => (
                <Button
                  key={action.label}
                  variant={action.primary ? 'default' : 'secondary'}
                  onClick={() => {
                    toast.close(item.id)
                    action.run()
                  }}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          {item.actionProps && <ToastPrimitive.Action render={<Button variant="secondary" />} />}
          <ToastPrimitive.Close
            aria-label="Dismiss"
            render={<Button variant="ghost" size="icon" />}
            className="opacity-0 group-hover/toast:opacity-100 focus-visible:opacity-100"
          >
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />
          </ToastPrimitive.Close>
        </div>
      </ToastPrimitive.Content>
    </Toast>
  ))
}

/** Toasts in the bottom-right corner, newest in front; hovering the stack fans it out. */
function Toaster({ children }: { children?: ReactNode }) {
  return (
    <ToastPrimitive.Provider toastManager={toast} limit={3}>
      {children}
      <ToastPrimitive.Portal>
        <ToastPrimitive.Viewport className="pointer-events-none fixed right-4 bottom-4 z-toast w-[330px] outline-none">
          <ToastList />
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  )
}

export { Toaster, toast }
