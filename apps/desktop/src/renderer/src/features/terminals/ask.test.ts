import { describe, expect, it } from 'vitest'

import { lastLines } from './ask'

describe('output sent to the agent', () => {
  it('keeps the last lines as they read on screen', () => {
    const output =
      '\u001b[32mready\u001b[0m\r\nbuilding 10%\rbuilding 100%\r\nError: \u001b[1mboom\u001b[22m\r\n\r\n'
    expect(lastLines(output)).toBe('ready\nbuilding 100%\nError: boom')
    expect(lastLines(output, 1)).toBe('Error: boom')
  })
})
