import type { CheckCommand, Project, ProjectConfig, ProjectConfigView } from '@ferro/protocol'
import { Add01Icon, Alert02Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useFetched } from '@/features/daemon/use-fetched'
import { PROJECT_FILE } from '@/features/line/project-file'
import { attempt } from '@/features/threads/store'

import { Field, Row, Section, Waiting } from './parts'

const MIN_ROUNDS = 1
const MAX_ROUNDS = 5

/** How the project's worktrees are set up, started and checked, from its `.ferro/project.toml`. */
export function ProjectConfigSections({ project }: { project: Project }) {
  const fetched = useFetched(
    project.id,
    () => window.ferro.request('project.config', { project: project.id }),
    0,
  )
  // What the last save returned, which is newer than what was fetched.
  const [saved, setSaved] = useState<ProjectConfigView | null>(null)
  if (fetched.state === 'loading') return <Waiting />
  if (fetched.state === 'failed') return <Waiting failed={fetched.message} />
  const view = saved ?? fetched.value

  const save = async (change: Partial<ProjectConfig>) => {
    const next = await window.ferro.request('project.setConfig', {
      project: project.id,
      config: { ...view.config, ...change },
    })
    setSaved(next)
  }

  if (view.error !== null) {
    return (
      <Section title="Worktrees">
        <Row
          title={
            <span className="flex items-center gap-1.5 text-attention">
              <Icon icon={Alert02Icon} />
              Ferro can't read {PROJECT_FILE}
            </span>
          }
          detail={`${view.error} Fix the file and Ferro reads it again here.`}
        >
          <Button
            variant="secondary"
            onClick={() => void window.ferro.revealPath(`${project.path}/${PROJECT_FILE}`)}
          >
            Reveal in Finder
          </Button>
        </Row>
      </Section>
    )
  }
  const { config } = view
  return (
    <>
      {view.uncommitted && (
        <div className="mb-3 flex items-center gap-2.5 rounded-xl bg-attention-tint px-3.5 py-2.5 text-[12.5px] text-attention">
          <Icon icon={Alert02Icon} />
          <span className="flex-1">
            Changes to <code className="font-mono text-[12px]">{PROJECT_FILE}</code> aren't
            committed, so your team doesn't have them yet.
          </span>
        </div>
      )}
      <Section
        title="Worktrees"
        detail={
          <>
            Saved to <code className="font-mono text-[11.5px]">{PROJECT_FILE}</code> in the project,
            for the whole team. A change applies to the next worktree.
          </>
        }
      >
        <Row id="setup" title="Setup" detail="Runs in each new worktree before the agent starts">
          <Field
            label="Setup command"
            value={config.setup ?? ''}
            placeholder="pnpm install"
            onSave={(text) => save({ setup: text.trim() === '' ? null : text })}
            className="w-64"
          />
        </Row>
        <Row
          id="copy"
          title="Copy into worktrees"
          detail="Files git ignores that each worktree needs, from the project's folder"
        >
          <Field
            label="Files to copy, separated by commas"
            value={config.copy.join(', ')}
            placeholder=".env, .env.local"
            onSave={(text) =>
              save({
                copy: text
                  .split(',')
                  .map((path) => path.trim())
                  .filter((path) => path !== ''),
              })
            }
            className="w-64"
          />
        </Row>
        <Row id="dev" title="Dev server" detail="Starts in a thread's Dev server card">
          <Field
            label="Dev server command"
            value={config.dev ?? ''}
            placeholder={view.detectedDev ?? 'npm run dev'}
            onSave={(text) => save({ dev: text.trim() === '' ? null : text })}
            className="w-64"
          />
        </Row>
      </Section>
      <ChecksSection view={view} save={save} />
    </>
  )
}

function ChecksSection({
  view,
  save,
}: {
  view: ProjectConfigView
  save: (change: Partial<ProjectConfig>) => Promise<void>
}) {
  const [adding, setAdding] = useState(false)
  const { checks } = view.config
  const named = checks ?? []
  const saveChecks = (next: CheckCommand[]) => save({ checks: next })
  const replace = (index: number, change: Partial<CheckCommand>) =>
    saveChecks(named.map((check, at) => (at === index ? { ...check, ...change } : check)))
  return (
    <Section
      title="Checks"
      detail={
        checks === null
          ? 'The project names no checks, so Ferro runs what its build files suggest. Name them to choose.'
          : 'Ferro runs these after each change. Failures go back to the agent.'
      }
    >
      {checks === null &&
        (view.detectedChecks.length === 0 ? (
          <Row
            id="checks"
            title={
              <span className="text-muted-foreground">Ferro found no test, lint or typecheck</span>
            }
          />
        ) : (
          <Row
            id="checks"
            title={<span className="text-muted-foreground">Suggested</span>}
            detail={
              <span className="mt-1 flex flex-wrap gap-1.5">
                {view.detectedChecks.map((check) => (
                  <span
                    key={check.name}
                    className="rounded-md bg-card px-2 py-0.5 font-mono text-[11.5px] text-subtle-foreground"
                  >
                    {check.run}
                  </span>
                ))}
              </span>
            }
          >
            <Button
              variant="secondary"
              onClick={() => void attempt(() => saveChecks(view.detectedChecks))}
            >
              Use these
            </Button>
          </Row>
        ))}
      {named.map((check, index) => (
        <Row
          // Names are unique in the file, and a renamed check is a new row.
          key={check.name}
          id={index === 0 ? 'checks' : undefined}
          className="group/check"
          title={
            <Field
              label="Check name"
              value={check.name}
              mono={false}
              onSave={(name) => replace(index, { name })}
              className="w-36 bg-transparent px-1.5 text-[13px] text-foreground hover:bg-card focus:bg-card"
            />
          }
        >
          <Field
            label={`${check.name} command`}
            value={check.run}
            onSave={(run) => replace(index, { run })}
            className="w-72"
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${check.name}`}
            className="opacity-0 group-hover/check:opacity-100 focus-visible:opacity-100"
            onClick={() => void attempt(() => saveChecks(named.filter((_, at) => at !== index)))}
          >
            <Icon icon={Cancel01Icon} />
          </Button>
        </Row>
      ))}
      {adding ? (
        <NewCheck
          onAdd={(check) => saveChecks([...named, check]).then(() => setAdding(false))}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <Row
          title={
            <Button variant="ghost" onClick={() => setAdding(true)} className="-ml-2">
              <Icon icon={Add01Icon} />
              Add check
            </Button>
          }
        />
      )}
      <Row
        id="fix-rounds"
        title="Fix rounds"
        detail="Failed checks, a review or CI go back to the agent this many times"
      >
        <Field
          label="Fix rounds"
          value={String(view.config.fixRounds)}
          validate={(text) =>
            /^\d+$/.test(text.trim()) && Number(text) >= MIN_ROUNDS && Number(text) <= MAX_ROUNDS
              ? null
              : `Type a number from ${MIN_ROUNDS} to ${MAX_ROUNDS}.`
          }
          onSave={(text) => save({ fixRounds: Number(text) })}
          className="w-14 text-right"
        />
      </Row>
    </Section>
  )
}

/** A check being added: its name and command, saved together. */
function NewCheck({
  onAdd,
  onCancel,
}: {
  onAdd: (check: CheckCommand) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [run, setRun] = useState('')
  const [error, setError] = useState<string | null>(null)
  const add = async () => {
    try {
      await onAdd({ name, run })
    } catch (refused) {
      setError(refused instanceof Error ? refused.message : String(refused))
    }
  }
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Enter') void add()
    if (event.key === 'Escape') {
      event.stopPropagation()
      onCancel()
    }
  }
  const field =
    'h-7.5 rounded-md bg-card px-2.5 text-[12px] outline-none placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring'
  return (
    <Row
      title={
        <input
          aria-label="New check name"
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by the user to type in
          autoFocus
          value={name}
          placeholder="test"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={keys}
          className={`${field} w-36`}
        />
      }
      detail={error && <span className="text-destructive">{error}</span>}
    >
      <input
        aria-label="New check command"
        value={run}
        placeholder="pnpm test"
        onChange={(event) => setRun(event.target.value)}
        onKeyDown={keys}
        className={`${field} w-72 font-mono`}
      />
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button
        variant="secondary"
        disabled={name.trim() === '' || run.trim() === ''}
        onClick={() => void add()}
      >
        Add
      </Button>
    </Row>
  )
}
