import type { Attachment } from '@ferro/protocol'
import { Cancel01Icon, File01Icon, Image01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'

import { previewOf } from './attach'

const IMAGE = /\.(?:png|jpe?g|gif|webp|heic|svg)$/i
const KILOBYTE = 1024
const MEGABYTE = KILOBYTE * 1024

/** Files that go, or went, with a message; removable while it's still a draft. */
export function AttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: readonly Attachment[]
  onRemove?: (attachment: Attachment) => void
}) {
  return (
    <ul aria-label="Attached files" className="flex flex-wrap gap-1.5">
      {attachments.map((attachment) => {
        const preview = previewOf(attachment)
        return (
          <li
            key={attachment.id}
            title={`${attachment.name} · ${size(attachment.size)}`}
            className="inline-flex h-6 items-center gap-1.5 rounded-full bg-hover pr-1 pl-1.5 text-[12px] text-subtle-foreground"
          >
            {preview ? (
              <img src={preview} alt="" className="size-4.5 rounded-sm object-cover" />
            ) : (
              <Icon icon={IMAGE.test(attachment.name) ? Image01Icon : File01Icon} />
            )}
            <span className="max-w-48 truncate pr-1">{attachment.name}</span>
            {onRemove && (
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => onRemove(attachment)}
                className="-ml-1 grid size-4.5 place-items-center rounded-full text-muted-foreground hover:bg-selected hover:text-foreground"
              >
                <Icon icon={Cancel01Icon} />
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function size(bytes: number): string {
  if (bytes < KILOBYTE) return `${bytes} B`
  if (bytes < MEGABYTE) return `${Math.round(bytes / KILOBYTE)} KB`
  return `${(bytes / MEGABYTE).toFixed(1)} MB`
}
