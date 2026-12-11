import { beforeEach, expect, test } from 'vitest'

import { chooseApproach, chooseWorkIn, useLineChoice } from './store'

beforeEach(() => {
  useLineChoice.setState({ approach: 'ship', workIn: 'worktree' })
})

test('working in the checkout drops the workflow, which needs a worktree', () => {
  chooseWorkIn('checkout')

  expect(useLineChoice.getState()).toEqual({ approach: null, workIn: 'checkout' })
})

test('a workflow moves the work back to a worktree', () => {
  chooseWorkIn('checkout')
  chooseApproach('quickFix')

  expect(useLineChoice.getState()).toEqual({ approach: 'quickFix', workIn: 'worktree' })
})

test('planning a goal or building only keeps the checkout', () => {
  chooseWorkIn('checkout')
  chooseApproach('goal')
  chooseApproach(null)

  expect(useLineChoice.getState()).toEqual({ approach: null, workIn: 'checkout' })
})
