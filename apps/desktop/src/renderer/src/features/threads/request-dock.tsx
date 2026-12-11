import type { AgentRequest, Answer, Question, ThreadId } from '@ferro/protocol'
import { CheckListIcon, HelpCircleIcon, Shield01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { createContext, type ReactNode, use, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { Markdown } from './markdown'
import { answerRequest } from './store'

/** An agent marks the option it suggests this way; Ferro shows it as a badge instead. */
const RECOMMENDED = ' (Recommended)'

/** Which open request this is and how many there are, when more than one waits. */
const QueuedContext = createContext(1)

/**
 * Takes the composer's place while the agent, named `agent`, waits on the user. `queued` is how
 * many requests are open, this one, the oldest, among them.
 */
export function RequestDock({
  thread,
  agent,
  request,
  queued,
}: {
  thread: ThreadId
  agent: string
  request: AgentRequest
  queued: number
}) {
  return (
    <QueuedContext value={queued}>
      <RequestBody thread={thread} agent={agent} request={request} />
    </QueuedContext>
  )
}

function RequestBody({
  thread,
  agent,
  request,
}: {
  thread: ThreadId
  agent: string
  request: AgentRequest
}) {
  const answer = (given: Answer) => answerRequest(thread, request, given)
  const { kind } = request
  switch (kind.type) {
    case 'approval':
      return (
        <Dock icon={Shield01Icon} label={`${agent} wants approval`} title={kind.summary}>
          {kind.detail && (
            <div className="mt-0.5 mb-1 rounded-lg bg-card px-3 py-2.5 font-mono text-[12px] tracking-normal break-all whitespace-pre-wrap select-text">
              {kind.detail}
            </div>
          )}
          <Buttons>
            <Button variant="ghost" onClick={() => answer({ type: 'deny' })}>
              Deny
            </Button>
            <Button variant="secondary" onClick={() => answer({ type: 'allowAlways' })}>
              Allow in this thread
            </Button>
            <Button onClick={() => answer({ type: 'allow' })}>Allow once</Button>
          </Buttons>
        </Dock>
      )
    case 'question':
      return <Questions agent={agent} questions={kind.questions} onAnswer={answer} />
    case 'planReview':
      return <PlanReview agent={agent} markdown={kind.markdown} onAnswer={answer} />
  }
}

function Questions({
  agent,
  questions,
  onAnswer,
}: {
  agent: string
  questions: Question[]
  onAnswer: (answer: Answer) => void
}) {
  const [chosen, setChosen] = useState<string[][]>(() => questions.map(() => []))
  const [written, setWritten] = useState<string[]>(() => questions.map(() => ''))
  const answers = questions.map((_, index) => {
    const own = written[index]?.trim() ?? ''
    return own === '' ? (chosen[index] ?? []) : [own]
  })
  const complete = answers.every((answer) => answer.length > 0)

  const choose = (index: number, question: Question, label: string) => {
    setChosen((all) =>
      all.map((picked, at) => {
        if (at !== index) return picked
        if (!question.multiple) return [label]
        return picked.includes(label) ? picked.filter((each) => each !== label) : [...picked, label]
      }),
    )
  }

  return (
    <Dock
      icon={HelpCircleIcon}
      label={`${agent} asks`}
      title={
        questions.length === 1 ? (questions[0]?.prompt ?? '') : `${questions.length} questions`
      }
    >
      {questions.map((question, index) => (
        <div key={question.prompt} className={cn(index > 0 && 'mt-3')}>
          {questions.length > 1 && <h4 className="mb-1.5 font-medium">{question.prompt}</h4>}
          {question.options.map((option, number) => {
            const recommended = option.label.endsWith(RECOMMENDED)
            const selected = chosen[index]?.includes(option.label) ?? false
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={selected}
                onClick={() => choose(index, question, option.label)}
                className={cn(
                  'grid w-full grid-cols-[22px_1fr_auto] items-start gap-x-2 rounded-lg px-2.5 py-2.25 text-left hover:bg-hover',
                  selected && 'bg-selected hover:bg-selected',
                )}
              >
                <span className="grid size-5 place-items-center rounded-sm bg-hover text-[11px] text-subtle-foreground">
                  {number + 1}
                </span>
                <span>
                  {recommended ? option.label.slice(0, -RECOMMENDED.length) : option.label}
                </span>
                {recommended ? (
                  <span className="rounded-full bg-progress-tint px-1.75 py-px text-[11px] text-progress">
                    Recommended
                  </span>
                ) : (
                  <span />
                )}
                {option.description && (
                  <span className="col-start-2 col-end-4 text-[12px] text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </button>
            )
          })}
          <input
            value={written[index] ?? ''}
            onChange={(event) =>
              setWritten((all) => all.map((text, at) => (at === index ? event.target.value : text)))
            }
            placeholder="Or answer in your own words…"
            aria-label={`Your answer to: ${question.prompt}`}
            className="mt-2 h-9 w-full rounded-lg border-0 bg-card px-3 text-foreground outline-none placeholder:text-faint"
          />
        </div>
      ))}
      <Buttons>
        <Button variant="ghost" onClick={() => onAnswer({ type: 'deny' })}>
          Skip
        </Button>
        <Button onClick={() => complete && onAnswer({ type: 'answers', answers })}>Answer</Button>
      </Buttons>
    </Dock>
  )
}

function PlanReview({
  agent,
  markdown,
  onAnswer,
}: {
  agent: string
  markdown: string
  onAnswer: (answer: Answer) => void
}) {
  const [feedback, setFeedback] = useState('')
  const changes = feedback.trim()
  return (
    <Dock icon={CheckListIcon} label={`${agent} made a plan`} title="Start on this plan?">
      <div className="max-h-64 overflow-auto rounded-lg bg-card px-3 py-2.5 text-[13px] select-text">
        <Markdown text={markdown} />
      </div>
      <input
        value={feedback}
        onChange={(event) => setFeedback(event.target.value)}
        placeholder="Or say what to change…"
        aria-label="What to change in the plan"
        className="mt-2 h-9 w-full rounded-lg border-0 bg-card px-3 text-foreground outline-none placeholder:text-faint focus:ring-muted-foreground"
      />
      <Buttons>
        {changes === '' ? (
          <Button onClick={() => onAnswer({ type: 'allow' })}>Start building</Button>
        ) : (
          <Button onClick={() => onAnswer({ type: 'answers', answers: [[changes]] })}>
            Send changes
          </Button>
        )}
      </Buttons>
    </Dock>
  )
}

function Dock({
  icon,
  label,
  title,
  children,
}: {
  icon: IconSvgElement
  label: string
  title: string
  children: ReactNode
}) {
  const queued = use(QueuedContext)
  return (
    <section
      aria-label={label}
      className="rounded-3xl bg-raised p-3.5 ring-1 ring-attention/35 ring-inset"
    >
      <div className="mb-1.5 flex items-center gap-2 text-[12px] text-attention">
        <Icon icon={icon} />
        {label}
        {queued > 1 && <span className="ml-auto text-muted-foreground">1 of {queued}</span>}
      </div>
      <h3 className="mb-2.5 text-[14px] font-medium tracking-[-0.01em]">{title}</h3>
      {children}
    </section>
  )
}

/** The answers, on the right with the main one last, as in the app's other action rows. */
function Buttons({ children }: { children: ReactNode }) {
  return <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">{children}</div>
}
