import type { AgentRequest, Answer, Question, ThreadId } from '@ferro/protocol'
import { CheckListIcon, HelpCircleIcon, Shield01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { createContext, type ReactNode, use, useEffect, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { isEditable } from '@/features/commands/keys'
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

/** After a single-choice pick, the wizard moves on once the pick has shown. */
const ADVANCE_MS = 200

/** Several questions are asked one at a time, with a step for each above the question. */
function Questions({
  agent,
  questions,
  onAnswer,
}: {
  agent: string
  questions: Question[]
  onAnswer: (answer: Answer) => void
}) {
  const [step, setStep] = useState(0)
  const [chosen, setChosen] = useState<string[][]>(() => questions.map(() => []))
  const [written, setWritten] = useState<string[]>(() => questions.map(() => ''))
  const advance = useRef<ReturnType<typeof setTimeout>>(undefined)
  const answers = questions.map((_, index) => {
    const own = written[index]?.trim() ?? ''
    return own === '' ? (chosen[index] ?? []) : [own]
  })
  const question = questions[step]
  const last = step === questions.length - 1
  const answered = (answers[step]?.length ?? 0) > 0

  const go = (to: number) => {
    clearTimeout(advance.current)
    setStep(to)
  }
  const next = () => {
    if (!answered) return
    if (last) onAnswer({ type: 'answers', answers })
    else go(step + 1)
  }
  const choose = (label: string) => {
    if (!question) return
    setWritten((all) => all.map((text, at) => (at === step ? '' : text)))
    setChosen((all) =>
      all.map((picked, at) => {
        if (at !== step) return picked
        if (!question.multiple) return [label]
        return picked.includes(label) ? picked.filter((each) => each !== label) : [...picked, label]
      }),
    )
    if (!question.multiple && !last) {
      clearTimeout(advance.current)
      advance.current = setTimeout(() => setStep(step + 1), ADVANCE_MS)
    }
  }

  useEffect(() => () => clearTimeout(advance.current), [])
  useEffect(() => {
    if (!question) return undefined
    const pick = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isEditable(event.target)) return
      const option = question.options[Number(event.key) - 1]
      if (!option) return
      event.preventDefault()
      if (!event.repeat) choose(option.label)
    }
    document.addEventListener('keydown', pick)
    return () => document.removeEventListener('keydown', pick)
  })

  if (!question) return null
  return (
    <Dock
      icon={HelpCircleIcon}
      label={`${agent} asks`}
      title={question.prompt}
      steps={
        questions.length > 1 && (
          <Steps
            headers={questions.map((each, index) => each.header ?? `Question ${index + 1}`)}
            step={step}
            answered={answers.map((each) => each.length > 0)}
            onStep={go}
          />
        )
      }
    >
      {question.multiple && (
        <p className="-mt-1.5 mb-1.5 px-0.5 text-[12px] text-muted-foreground">
          Pick any that apply.
        </p>
      )}
      {question.options.map((option, number) => {
        const recommended = option.label.endsWith(RECOMMENDED)
        const selected = chosen[step]?.includes(option.label) ?? false
        return (
          <button
            key={option.label}
            type="button"
            data-choice
            aria-pressed={selected}
            onClick={() => choose(option.label)}
            className={cn(
              'grid w-full grid-cols-[22px_1fr_auto] items-start gap-x-2 rounded-lg px-2.5 py-2.25 text-left hover:bg-hover',
              selected && 'bg-selected hover:bg-selected',
            )}
          >
            <span
              className={cn(
                'grid size-5 place-items-center rounded-sm bg-hover text-[11px] text-subtle-foreground',
                selected && 'bg-progress text-primary-foreground',
              )}
            >
              {selected ? <Icon icon={Tick02Icon} size="sm" /> : number + 1}
            </span>
            <span>{recommended ? option.label.slice(0, -RECOMMENDED.length) : option.label}</span>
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
        key={step}
        value={written[step] ?? ''}
        onChange={(event) =>
          setWritten((all) => all.map((text, at) => (at === step ? event.target.value : text)))
        }
        onKeyDown={(event) => {
          if (event.key === 'Enter') next()
        }}
        placeholder="Or answer in your own words…"
        aria-label={`Your answer to: ${question.prompt}`}
        className="mt-2 h-9 w-full rounded-lg border-0 bg-card px-3 text-foreground outline-none placeholder:text-faint"
      />
      <Buttons>
        <Button variant="ghost" onClick={() => onAnswer({ type: 'deny' })}>
          Skip
        </Button>
        {step > 0 && (
          <Button variant="secondary" onClick={() => go(step - 1)}>
            Back
          </Button>
        )}
        <Button disabled={!answered} onClick={next}>
          {last ? 'Answer' : 'Next'}
        </Button>
      </Buttons>
    </Dock>
  )
}

/** One step per question: where you are, which are answered, and a way back to any of them. */
function Steps({
  headers,
  step,
  answered,
  onStep,
}: {
  headers: string[]
  step: number
  answered: boolean[]
  onStep: (step: number) => void
}) {
  return (
    <div
      role="tablist"
      aria-label="Questions"
      className="mb-2 -ml-1 flex flex-wrap items-center gap-1"
    >
      {headers.map((header, index) => (
        <button
          key={header}
          type="button"
          role="tab"
          aria-selected={index === step}
          aria-label={`${header}, question ${index + 1} of ${headers.length}`}
          onClick={() => onStep(index)}
          className={cn(
            'flex h-6 items-center gap-1 rounded-full px-2.5 text-[12px] text-muted-foreground hover:bg-hover hover:text-foreground',
            index === step && 'bg-selected text-foreground hover:bg-selected',
          )}
        >
          {answered[index] && index !== step && (
            <Icon icon={Tick02Icon} size="sm" className="text-progress" />
          )}
          {header}
        </button>
      ))}
    </div>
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
  steps,
  children,
}: {
  icon: IconSvgElement
  label: string
  title: string
  /** Where a multi-step ask is, shown above its title. */
  steps?: ReactNode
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
      {steps}
      <h3 className="mb-2.5 text-[14px] font-medium tracking-[-0.01em]">{title}</h3>
      {children}
    </section>
  )
}

/** The answers, on the right with the main one last, as in the app's other action rows. */
function Buttons({ children }: { children: ReactNode }) {
  return <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">{children}</div>
}
