import { toast } from '@/components/ui/toast'

/** Failures repeat, so one toast takes the latest instead of stacking copies. */
const ERROR_ID = 'request-error'
const ERROR_MS = 8000
const INFO_MS = 5000

/** Something that failed, as one sentence the user can select and copy, and why if known. */
export function showError(message: string, why?: string): void {
  toast.add({
    id: ERROR_ID,
    type: 'error',
    title: sentence(message),
    description: why,
    timeout: ERROR_MS,
    priority: 'high',
  })
}

/** A short answer to something the user did, such as checking for updates. */
export function showInfo(title: string, description?: string): void {
  toast.add({ type: 'info', title, description, timeout: INFO_MS })
}

function sentence(text: string): string {
  const trimmed = text.trim()
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}
