import type { Line } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import type { LineNote } from '@/features/threads/transcript'

import { type LineFacts, lineStatus, stationReports } from './line-status'

const LINE: Line = {
  workflow: 'ship',
  stage: 'build',
  rounds: 0,
  gate: null,
  pr: null,
  mergeWhenGreen: false,
}
const PR = {
  number: 142,
  url: 'https://github.com/o/r/pull/142',
  head: 'abc',
  ci: 'pending' as const,
}

const facts = (line: Partial<Line>, more: Partial<LineFacts> = {}): LineFacts => ({
  line: { ...LINE, ...line },
  state: 'running',
  branch: 'ferro/dark-mode',
  base: 'main',
  agent: 'Claude',
  activity: null,
  waiting: false,
  ...more,
})

const said = (status: ReturnType<typeof lineStatus>) => [status.title, status.detail, status.action]
const states = (status: ReturnType<typeof lineStatus>) => status.stations.map((each) => each.state)

describe('lineStatus', () => {
  it('says what the agent is doing while it builds', () => {
    const status = lineStatus(facts({}, { activity: 'Running pnpm test' }))

    expect(said(status)).toEqual(['Build', 'Running pnpm test', null])
    expect(states(status)).toEqual(['current', 'next', 'next', 'next', 'next'])
  })

  it('offers to ship at the ship gate, naming what passed for the workflow', () => {
    const ship = lineStatus(facts({ stage: 'ship', gate: { type: 'ship' } }, { state: 'idle' }))
    const quick = lineStatus(
      facts({ workflow: 'quickFix', stage: 'ship', gate: { type: 'ship' } }, { state: 'idle' }),
    )

    expect(said(ship)).toEqual(['Ready to ship', 'checks passed, Reviewer approved', 'ship'])
    expect(states(ship)).toEqual(['done', 'done', 'done', 'waiting', 'next'])
    expect(said(quick)).toEqual(['Ready to ship', 'checks passed', 'ship'])
  })

  it('offers to merge, through the PR or straight into the base without a forge', () => {
    const gate = { stage: 'merge' as const, gate: { type: 'merge' as const } }

    expect(said(lineStatus(facts({ ...gate, pr: PR }, { state: 'idle' })))).toEqual([
      'PR #142',
      'CI passed',
      'merge',
    ])
    expect(said(lineStatus(facts(gate, { state: 'idle' })))).toEqual([
      'Ready to merge',
      'committed on ferro/dark-mode',
      'merge',
    ])
  })

  it('watches CI on an open PR without asking the user for anything', () => {
    const status = lineStatus(facts({ stage: 'merge', pr: PR }, { state: 'idle' }))

    expect(said(status)).toEqual(['PR #142', 'waiting for CI', null])
    expect(states(status).at(-1)).toBe('current')
  })

  it('hands a stuck line back with its reason', () => {
    const status = lineStatus(
      facts(
        { stage: 'checks', gate: { type: 'stuck', reason: 'lint failed twice' } },
        { state: 'idle' },
      ),
    )

    expect(said(status)).toEqual(['Stuck at Checks', 'lint failed twice', 'stuck'])
    expect(status.tone).toBe('attention')
  })

  it('lets an open question win over a gate', () => {
    const status = lineStatus(facts({ stage: 'ship', gate: { type: 'ship' } }, { waiting: true }))

    expect(said(status)).toEqual(['Waiting for your answer', null, null])
  })

  it('ends merged, with every station done', () => {
    const status = lineStatus(facts({ stage: 'done', pr: PR }, { state: 'idle' }))

    expect(said(status)).toEqual(['Merged into main', 'PR #142', null])
    expect(states(status)).toEqual(['done', 'done', 'done', 'done', 'done'])
  })
})

describe('stationReports', () => {
  const notes: LineNote[] = [
    {
      type: 'checksRan',
      round: 0,
      at: 1,
      results: [
        { name: 'test', command: 'pnpm test', passed: false, durationMs: 1000, output: '' },
        { name: 'lint', command: 'pnpm lint', passed: true, durationMs: 500, output: '' },
      ],
    },
    {
      type: 'checksRan',
      round: 1,
      at: 2,
      results: [
        { name: 'test', command: 'pnpm test', passed: true, durationMs: 1200, output: '' },
        { name: 'lint', command: 'pnpm lint', passed: true, durationMs: 500, output: '' },
      ],
    },
    { type: 'reviewed', at: 3, verdict: { approved: false, summary: '', notes: ['a', 'b'] } },
  ]

  it('reports the latest round of each station reached, and promises the rest', () => {
    const reports = stationReports({ ...LINE, stage: 'review', rounds: 1 }, notes)

    expect(reports.map((report) => [report.reached, report.summary])).toEqual([
      [true, 'Fix round 1'],
      [true, '2 passed · 1.7s'],
      [true, 'Wants changes · 2 notes'],
      [false, 'Commits, pushes and opens a pull request'],
      [false, 'Merges once CI passes'],
    ])
  })

  it('reads CI from the open PR before any CI note arrives', () => {
    const merging = { ...LINE, stage: 'merge' as const }

    expect(stationReports({ ...merging, pr: { ...PR, ci: 'passed' } }, []).at(-1)?.summary).toBe(
      'CI passed',
    )
    expect(stationReports({ ...merging, pr: PR }, []).at(-1)?.summary).toBe('Waiting for CI')
  })
})
