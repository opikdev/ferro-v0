import type { CiState, Line, Stage, ThreadState } from '@ferro/protocol'

import type { LineNote } from '@/features/threads/transcript'

import { STAGE_NAMES, WORKFLOWS } from './workflows'

export type Station = 'done' | 'current' | 'waiting' | 'next'

/** What the user acts on here: a gate to pass, or a stuck line to hand back. */
export type LineAction = 'ship' | 'merge' | 'stuck' | null

export interface LineStatus {
  stations: { stage: Stage; state: Station }[]
  title: string
  detail: string | null
  tone: 'progress' | 'attention' | 'merged' | 'muted'
  action: LineAction
}

export interface LineFacts {
  line: Line
  state: ThreadState
  branch: string
  base: string
  agent: string
  /** What the agent is doing now, while a turn runs: "Running pnpm test". */
  activity: string | null
  /** A question or approval is open, which wins over everything else. */
  waiting: boolean
}

const WORK: Partial<Record<Stage, string>> = {
  checks: "running the project's checks",
  review: 'the Reviewer is reading the change',
  ship: 'committing and opening the pull request',
  merge: 'merging',
}

/** The widget's one line: where the change is, what's happening, and what the user can do. */
export function lineStatus(facts: LineFacts): LineStatus {
  const { line, state, waiting } = facts
  const { gate, pr } = line
  const atGate = gate !== null
  const ciWatch = line.stage === 'merge' && pr !== null && !atGate && state !== 'running'
  const stations = stationsOf(line, waiting || atGate || (state !== 'running' && !ciWatch))
  const at = (
    title: string,
    detail: string | null,
    tone: LineStatus['tone'],
    action: LineAction = null,
  ) => ({
    stations,
    title,
    detail,
    tone,
    action,
  })

  if (waiting) return at('Waiting for your answer', null, 'attention')
  if (line.stage === 'done') {
    return at(`Merged into ${facts.base}`, pr ? `PR #${pr.number}` : null, 'merged')
  }
  if (gate?.type === 'stuck')
    return at(`Stuck at ${STAGE_NAMES[line.stage]}`, gate.reason, 'attention', 'stuck')
  if (gate?.type === 'ship') {
    const passed = line.workflow === 'ship' ? 'checks passed, Reviewer approved' : 'checks passed'
    return at('Ready to ship', passed, 'attention', 'ship')
  }
  if (gate?.type === 'merge') {
    return pr
      ? at(`PR #${pr.number}`, 'CI passed', 'attention', 'merge')
      : at('Ready to merge', `committed on ${facts.branch}`, 'attention', 'merge')
  }
  if (line.stage === 'merge' && pr) {
    const fixing = pr.ci === 'failed' || state === 'running'
    return at(
      `PR #${pr.number}`,
      fixing ? `CI failed, fix round ${Math.max(1, line.rounds)}` : 'waiting for CI',
      'progress',
    )
  }
  const name = STAGE_NAMES[line.stage]
  if (state !== 'running') return at(name, null, 'muted')
  if (line.stage === 'build') {
    const detail = line.rounds > 0 ? `fixing what failed, round ${line.rounds}` : facts.activity
    return at(name, detail ?? `${facts.agent} is working`, 'progress')
  }
  return at(name, WORK[line.stage] ?? null, 'progress')
}

function stationsOf(line: Line, halted: boolean): LineStatus['stations'] {
  const { stages } = WORKFLOWS[line.workflow]
  const at = line.stage === 'done' ? stages.length : stages.indexOf(line.stage)
  return stages.map((stage, index) => ({
    stage,
    state: index < at ? 'done' : index === at ? (halted ? 'waiting' : 'current') : 'next',
  }))
}

/** One station's row when the widget opens: how it went, or what it will do. */
export interface StationReport {
  stage: Stage
  reached: boolean
  summary: string
}

const PROMISES: Record<Stage, string> = {
  build: 'The agent makes the change',
  checks: "Runs the project's checks",
  review: 'The Reviewer reads the change',
  ship: 'Commits, pushes and opens a pull request',
  merge: 'Merges once CI passes',
  done: '',
}

/** Each station's story so far, from the notes the line left in the transcript. */
export function stationReports(line: Line, notes: readonly LineNote[]): StationReport[] {
  const { stages } = WORKFLOWS[line.workflow]
  const at = line.stage === 'done' ? stages.length : stages.indexOf(line.stage)
  const latest = <T extends LineNote['type']>(type: T) =>
    notes.findLast((note): note is Extract<LineNote, { type: T }> => note.type === type)
  return stages.map((stage, index) => {
    const reached = index <= at
    if (!reached) return { stage, reached, summary: PROMISES[stage] }
    const fallback = index < at ? 'Done' : 'In progress'
    return { stage, reached, summary: reportOf(stage, line, latest) ?? fallback }
  })
}

const CI_SAYS: Record<CiState, string> = {
  pending: 'Waiting for CI',
  passed: 'CI passed',
  failed: 'CI failed',
}

type Latest = <T extends LineNote['type']>(type: T) => Extract<LineNote, { type: T }> | undefined

function reportOf(stage: Stage, line: Line, latest: Latest): string | null {
  switch (stage) {
    case 'build':
      return line.rounds > 0 ? `Fix round ${line.rounds}` : 'Made the change'
    case 'checks': {
      const ran = latest('checksRan')
      if (!ran) return null
      const failed = ran.results.filter((result) => !result.passed).length
      const seconds = ran.results.reduce((sum, result) => sum + result.durationMs, 0) / 1000
      return failed > 0
        ? `${failed} of ${ran.results.length} failed`
        : `${ran.results.length} passed · ${seconds.toFixed(1)}s`
    }
    case 'review': {
      const reviewed = latest('reviewed')
      if (!reviewed) return null
      const notes = reviewed.verdict.notes.length
      return reviewed.verdict.approved
        ? 'Approved'
        : `Wants changes · ${notes} ${notes === 1 ? 'note' : 'notes'}`
    }
    case 'ship': {
      const shipped = latest('shipped')
      if (!shipped) return null
      const commit = `Committed ${shipped.commit.slice(0, 7)}`
      return shipped.pr ? `${commit} · PR #${shipped.pr.number}` : commit
    }
    case 'merge': {
      if (latest('merged')) return 'Merged'
      const ci = latest('ciFinished')
      if (!ci) return line.pr ? CI_SAYS[line.pr.ci] : null
      const passed = ci.checks.filter((check) => check.passed).length
      return `CI ${passed} of ${ci.checks.length} passed`
    }
    case 'done':
      return null
  }
}
