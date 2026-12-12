import type { Attachment as AttachmentFile } from '@ferro/protocol'
import { Cancel01Icon, File01Icon, Image01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Attachment, AttachmentAction, AttachmentActions } from '@/components/ui/attachment'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

import { previewOf } from './attach'

const IMAGE = /\.(?:png|jpe?g|gif|webp|heic|svg)$/i
const KILOBYTE = 1024
const MEGABYTE = KILOBYTE * 1024

/** Files that go, or went, with a message; removable while it's still a draft. */
export function AttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: readonly AttachmentFile[]
  onRemove?: (attachment: AttachmentFile) => void
}) {
  return (
    <ul aria-label="Attached files" className="flex flex-wrap gap-1.5">
      {attachments.map((attachment) => {
        const preview = previewOf(attachment)
        return (
          <li key={attachment.id}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Attachment
                    size="xs"
                    className="h-6 min-w-0 gap-1.5 rounded-full border-0 bg-hover pr-1 pl-1.5 text-[12px] text-subtle-foreground"
                  />
                }
              >
                {preview ? (
                  <img src={preview} alt="" className="size-4.5 rounded-sm object-cover" />
                ) : (
                  <Icon icon={IMAGE.test(attachment.name) ? Image01Icon : File01Icon} />
                )}
                <span className="max-w-48 truncate pr-1">{attachment.name}</span>
                {onRemove && (
                  <AttachmentActions className="-ml-1">
                    <AttachmentAction
                      aria-label={`Remove ${attachment.name}`}
                      onClick={() => onRemove(attachment)}
                      className="size-4.5 rounded-full text-muted-foreground hover:text-foreground"
                    >
                      <Icon icon={Cancel01Icon} />
                    </AttachmentAction>
                  </AttachmentActions>
                )}
              </TooltipTrigger>
              <TooltipContent>{`${attachment.name} · ${size(attachment.size)}`}</TooltipContent>
            </Tooltip>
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
