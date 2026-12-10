import { describe, expect, it, vi } from 'vitest'

import { handleEscape, pushEscape } from './escape'

// Tests run in Node, which has no DOM; Esc pressed inside a popup is checked with `instanceof`.
vi.stubGlobal('Element', EventTarget)

const escape = { key: 'Escape', defaultPrevented: false, target: null }

describe('the Esc stack', () => {
  it('closes the latest first, then the one under it', () => {
    const closed: string[] = []
    const popView = pushEscape(() => closed.push('view'))
    const popPanel = pushEscape(() => closed.push('panel'))
    expect(handleEscape(escape)).toBe(true)
    popPanel()
    expect(handleEscape(escape)).toBe(true)
    popView()
    expect(closed).toEqual(['panel', 'view'])
  })

  it('leaves an Esc alone that something else took, or with nothing open', () => {
    const close = vi.fn<() => void>()
    expect(handleEscape(escape)).toBe(false)
    const pop = pushEscape(close)
    expect(handleEscape({ ...escape, defaultPrevented: true })).toBe(false)
    expect(handleEscape({ ...escape, key: 'Enter' })).toBe(false)
    pop()
    expect(close).not.toHaveBeenCalled()
  })

  it('keeps others in place when one leaves from the middle', () => {
    const closed: string[] = []
    const popA = pushEscape(() => closed.push('a'))
    const popB = pushEscape(() => closed.push('b'))
    const popC = pushEscape(() => closed.push('c'))
    popB()
    handleEscape(escape)
    popC()
    handleEscape(escape)
    popA()
    expect(closed).toEqual(['c', 'a'])
  })
})
