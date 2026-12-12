import type { ThreadId } from '@ferro/protocol'
import { Cancel01Icon, CodeIcon, Comment01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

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
        <li key={comment.id}>
          <Badge
            variant="secondary"
            title={isReference(comment) ? comment.code : comment.text}
            className="pr-1 text-subtle-foreground"
          >
            <Icon icon={isReference(comment) ? CodeIcon : Comment01Icon} />
            <span className="max-w-48 truncate font-mono tracking-normal">
              {where({ ...comment, path: comment.path.split('/').at(-1) ?? comment.path })}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${isReference(comment) ? 'the code from' : 'the comment on'} ${where(comment)}`}
              onClick={() => removeComment(thread, comment.id)}
              className="size-4.5 rounded-full text-muted-foreground hover:bg-selected hover:text-foreground"
            >
              <Icon icon={Cancel01Icon} />
            </Button>
          </Badge>
        </li>
      ))}
    </ul>
  )
}
