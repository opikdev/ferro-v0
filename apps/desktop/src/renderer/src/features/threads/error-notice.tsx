import { Alert02Icon, Cancel01Icon } from '@hugeicons/core-free-icons'

import { Icon, IconAction } from '@/components/icon'

import { dismissError, useThreads } from './store'

/** The last request that failed, such as adding a folder that isn't a repository. */
export function ErrorNotice() {
  const error = useThreads((state) => state.error)
  if (error === null) return null

  return (
    <div
      role="alert"
      className="fixed bottom-4 left-1/2 z-50 flex max-w-[min(560px,90vw)] -translate-x-1/2 items-center gap-3 rounded-lg bg-popover py-1.5 pr-1.5 pl-3 shadow-2xl"
    >
      <Icon icon={Alert02Icon} size="md" className="text-attention" />
      <p className="min-w-0 flex-1 break-words">{sentence(error)}</p>
      <IconAction icon={Cancel01Icon} label="Dismiss" onClick={dismissError} />
    </div>
  )
}

function sentence(text: string): string {
  const trimmed = text.trim()
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}
