import { describe, expect, it } from 'vitest'

import { chunks, inputWriter } from './input-writer'

describe('terminal input', () => {
  it('goes in pieces that never split a character', () => {
    expect(chunks('abcdef', 4)).toEqual(['abcd', 'ef'])
    expect(chunks('abc😀d', 4)).toEqual(['abc', '😀d'])
    expect(chunks('', 4)).toEqual([])
  })

  it('arrives in the order it was typed, even when a paste is slow', async () => {
    const sent: string[] = []
    const write = inputWriter(
      async (data) => {
        // The first piece is the slowest, so sending the next before it finishes would reorder them.
        await new Promise((resolve) => setTimeout(resolve, data.length > 1000 ? 10 : 0))
        sent.push(data)
      },
      () => {},
    )
    write('x'.repeat(5000))
    write('y')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sent.map((data) => data.length)).toEqual([4096, 904, 1])
  })

  it('stops after a write fails', async () => {
    const sent: string[] = []
    const errors: unknown[] = []
    const write = inputWriter(
      async (data) => {
        if (data === 'bad') throw new Error('gone')
        sent.push(data)
      },
      (error) => errors.push(error),
    )
    write('a')
    write('bad')
    write('c')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(sent).toEqual(['a'])
    expect(errors).toHaveLength(1)
  })
})
