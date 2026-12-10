import type { AgentRequest, Thread } from '@ferro/protocol'
import { GitBranchIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { AgentLabel } from '@/features/agents/agent-label'
import { AGENT_NAMES } from '@/features/agents/names'
import { CommentChips } from '@/features/changes/comment-chips'
import { clearComments, useComments, withComments } from '@/features/changes/comments'

import { Composer } from './composer'
import { ProjectTile } from './project-tile'
import { RequestDock } from './request-dock'
import { useStickToBottom } from './stick-to-bottom'
import { interruptTurn, projectOf, sendTurn, useThreads } from './store'
import type { Transcript } from './transcript'
import { TranscriptView } from './transcript-view'

/** A Thread card's body: the conversation, then what the user can do next. */
export function ThreadView({ thread }: { thread: Thread }) {
  const transcript = useThreads((state) => state.transcripts[thread.id])
  const project = useThreads((state) => projectOf(state.projects, thread.project))
  const { scroller, content } = useStickToBottom<HTMLDivElement, HTMLDivElement>()
  const waiting = transcript && waitingRequest(transcript)
  const running = transcript?.turns.at(-1)?.status === 'running'
  const agent = AGENT_NAMES[thread.runtime]
  const comments = useComments(thread.id)
  const send = async (prompt: string) => {
    const sent = await sendTurn(thread.id, withComments(prompt, comments))
    if (sent) clearComments(thread.id)
    return sent
  }

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto pt-1 pb-6">
        <div ref={content} className="mx-auto max-w-190 px-7 select-text">
          <header className="flex items-center gap-2.5 pt-2.5 pb-3.5">
            {project && <ProjectTile project={project} />}
            <h1 className="flex-1 truncate text-[16px] leading-5.5 font-medium tracking-[-0.015em]">
              {thread.title}
            </h1>
            <span
              title="Branch"
              className="inline-flex h-6 max-w-[45%] items-center gap-1.5 rounded-full bg-raised px-2.25 font-mono text-[12px] tracking-normal text-subtle-foreground"
            >
              <Icon icon={GitBranchIcon} />
              <span className="truncate">{thread.worktree.branch}</span>
            </span>
          </header>
          {transcript && <TranscriptView transcript={transcript} agent={agent} />}
        </div>
      </div>
      <div className="flex-none px-4 pb-3.5">
        <div className="mx-auto max-w-190">
          {waiting ? (
            <RequestDock key={waiting.id} thread={thread.id} agent={agent} request={waiting} />
          ) : (
            <Composer
              key={thread.id}
              placeholder={running ? `${agent} is working. Stop it to change course.` : 'Reply…'}
              controls={<AgentLabel thread={thread} />}
              running={running}
              context={transcript?.context ?? null}
              onSend={send}
              attachments={
                comments.length > 0 && <CommentChips thread={thread.id} comments={comments} />
              }
              onStop={() => interruptTurn(thread.id)}
            />
          )}
        </div>
      </div>
    </div>
  )
}

/** The request the agent is blocked on, if any: unanswered, in the running turn. */
function waitingRequest(transcript: Transcript): AgentRequest | undefined {
  const turn = transcript.turns.at(-1)
  if (turn?.status !== 'running') return undefined
  for (const item of turn.items.toReversed()) {
    if (item.kind.type === 'request' && item.kind.answer === null) return item.kind
  }
  return undefined
}
