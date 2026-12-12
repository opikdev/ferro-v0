import { beforeEach, expect, test } from 'vitest'

import type { Suggest } from '@/features/threads/use-suggestions'

import { useLineChoice } from './store'
import { workflowSuggest } from './workflow-suggest'

const commands: Suggest = (token) =>
  token.trigger === '/'
    ? { label: 'Commands', items: [{ id: '/init', label: '/init' }], empty: 'No command matches.' }
    : null

beforeEach(() => {
  useLineChoice.setState({ approach: null, workIn: 'worktree' })
})

test('offers matching workflows ahead of the commands', () => {
  const offer = workflowSuggest(commands)({ trigger: '/', query: 'qu', start: 0 })
  expect(offer?.items.map((item) => item.label)).toEqual(['Quick fix', '/init'])
})

test('matches a workflow typed as one word with dashes', () => {
  const offer = workflowSuggest(commands)({ trigger: '/', query: 'ship-a', start: 0 })
  expect(offer?.items[0]?.label).toBe('Ship a change')
})

test('picking a workflow chooses it instead of inserting text', () => {
  const offer = workflowSuggest(commands)({ trigger: '/', query: 'goal', start: 0 })
  const row = offer?.items[0]
  expect(row?.insert).toBeUndefined()
  row?.run?.()
  expect(useLineChoice.getState().approach).toBe('goal')
})

test('leaves other triggers to the rest', () => {
  expect(workflowSuggest(commands)({ trigger: '@', query: '', start: 0 })).toBeNull()
})
