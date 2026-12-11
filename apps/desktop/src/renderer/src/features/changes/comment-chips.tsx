import type { ThreadId } from '@ferro/protocol'
import { Cancel01Icon, CodeIcon, Comment01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'

import { isReference, type LineComment, removeComment, where } from './comments'

/** The review comments and picked code that go with the next message, each removable. */
export function CommentChips({
  thread,
  comments,
}: {
  thread: ThreadId
  comments: readonly LineComment[]
}) {
  return (
    <ul aria-label="Goes with the message" className="mb-2 flex flex-wrap gap-1.5">
      {comments.map((comment) => (
        <li
          key={comment.id}
          title={isReference(comment) ? comment.code : comment.text}
          className="inline-flex h-6 items-center gap-1.5 rounded-full bg-hover pr-1 pl-2.25 text-[12px] text-subtle-foreground"
        >
          <Icon icon={isReference(comment) ? CodeIcon : Comment01Icon} />
          <span className="max-w-48 truncate font-mono tracking-normal">
            {where({ ...comment, path: comment.path.split('/').at(-1) ?? comment.path })}
          </span>
          <button
            type="button"
            aria-label={`Remove ${isReference(comment) ? 'the code from' : 'the comment on'} ${where(comment)}`}
            onClick={() => removeComment(thread, comment.id)}
            className="grid size-4.5 place-items-center rounded-full text-muted-foreground hover:bg-selected hover:text-foreground"
          >
            <Icon icon={Cancel01Icon} />
          </button>
        </li>
      ))}
    </ul>
  )
}
