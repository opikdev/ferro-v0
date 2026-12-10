import type { AgentRequest, Answer, Question, ThreadId } from '@ferro/protocol'
import { CheckListIcon, HelpCircleIcon, Shield01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { type ReactNode, useState } from 'react'

import { Icon } from '@/components/icon'
import { cn } from '@/lib/utils'

import { Markdown } from './markdown'
import { answerRequest } from './store'

/** An agent marks the option it suggests this way; Ferro shows it as a badge instead. */
const RECOMMENDED = ' (Recommended)'

/** Takes the composer's place while the agent, named `agent`, waits on the user. */
export function RequestDock({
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
            <DockButton variant="primary" onClick={() => answer({ type: 'allow' })}>
              Allow once
            </DockButton>
            <DockButton variant="secondary" onClick={() => answer({ type: 'allowAlways' })}>
              Allow in this thread
            </DockButton>
            <DockButton variant="ghost" onClick={() => answer({ type: 'deny' })}>
              Deny
            </DockButton>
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
                  'grid w-full grid-cols-[22px_1fr_auto] items-start gap-x-2 rounded-lg px-2.5 py-2.25 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring',
                  selected && 'bg-selected hover:bg-selected',
                )}
              >
                <span className="grid size-5 place-items-center rounded-[5px] bg-hover text-[11px] text-subtle-foreground">
                  {number + 1}
                </span>
                <span>
                  {recommended ? option.label.slice(0, -RECOMMENDED.length) : option.label}
                </span>
                {recommended ? (
                  <span className="rounded-full bg-progress/10 px-1.75 py-px text-[11px] text-progress">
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
            className="mt-2 h-9 w-full rounded-lg border-0 bg-card px-3 text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-muted-foreground focus:ring-inset"
          />
        </div>
      ))}
      <Buttons>
        <DockButton
          variant="primary"
          onClick={() => complete && onAnswer({ type: 'answers', answers })}
        >
          Answer
        </DockButton>
        <DockButton variant="ghost" onClick={() => onAnswer({ type: 'deny' })}>
          Skip
        </DockButton>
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
        className="mt-2 h-9 w-full rounded-lg border-0 bg-card px-3 text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-muted-foreground focus:ring-inset"
      />
      <Buttons>
        {changes === '' ? (
          <DockButton variant="primary" onClick={() => onAnswer({ type: 'allow' })}>
            Start building
          </DockButton>
        ) : (
          <DockButton
            variant="primary"
            onClick={() => onAnswer({ type: 'answers', answers: [[changes]] })}
          >
            Send changes
          </DockButton>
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
  return (
    <section
      aria-label={label}
      className="rounded-[14px] bg-raised p-3.5 ring-1 ring-attention/35 ring-inset"
    >
      <div className="mb-1.5 flex items-center gap-2 text-[12px] text-attention">
        <Icon icon={icon} />
        {label}
      </div>
      <h3 className="mb-2.5 text-[14px] font-medium tracking-[-0.01em]">{title}</h3>
      {children}
    </section>
  )
}

function Buttons({ children }: { children: ReactNode }) {
  return <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{children}</div>
}

const BUTTON_VARIANTS = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
  secondary: 'bg-hover text-foreground hover:bg-selected',
  ghost: 'text-subtle-foreground hover:bg-hover hover:text-foreground',
} as const

function DockButton({
  variant,
  onClick,
  children,
}: {
  variant: keyof typeof BUTTON_VARIANTS
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-7.5 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium whitespace-nowrap outline-none focus-visible:ring-1 focus-visible:ring-ring',
        BUTTON_VARIANTS[variant],
      )}
    >
      {children}
    </button>
  )
}
