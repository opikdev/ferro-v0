import type { ThreadId } from '@ferro/protocol'
import { Cancel01Icon, Comment01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'

import { type LineComment, removeComment } from './comments'

/** The review comments that go with the next message, each removable. */
export function CommentChips({
  thread,
  comments,
}: {
  thread: ThreadId
  comments: readonly LineComment[]
}) {
  return (
    <ul aria-label="Review comments to send" className="mb-2 flex flex-wrap gap-1.5">
      {comments.map((comment) => (
        <li
          key={comment.id}
          title={comment.text}
          className="inline-flex h-6 items-center gap-1.5 rounded-full bg-hover pr-1 pl-2.25 text-[12px] text-subtle-foreground"
        >
          <Icon icon={Comment01Icon} />
          <span className="max-w-48 truncate font-mono tracking-normal">
            {comment.path.split('/').at(-1)}:{comment.line}
          </span>
          <button
            type="button"
            aria-label={`Remove the comment on ${comment.path} line ${comment.line}`}
            onClick={() => removeComment(thread, comment.id)}
            className="grid size-4.5 place-items-center rounded-full text-muted-foreground outline-none hover:bg-selected hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          >
            <Icon icon={Cancel01Icon} size="sm" />
          </button>
        </li>
      ))}
    </ul>
  )
}
