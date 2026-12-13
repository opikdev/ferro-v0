import { afterEach, describe, expect, it } from 'vitest'

import { boundTo, keysOf, readOverrides, rebind, setKeyOverrides } from './keymap'

afterEach(() => setKeyOverrides({}))

describe('keymap', () => {
  it('uses the user’s keys in place of a command’s own', () => {
    expect(keysOf('newThread')).toEqual(['mod+n'])
    setKeyOverrides({ newThread: ['alt+mod+n'] })
    expect(keysOf('newThread')).toEqual(['alt+mod+n'])
    expect(boundTo('mod+n', 'settings')).toBeUndefined()
  })

  it('finds the command that already has the keys', () => {
    expect(boundTo('mod+k', 'newThread')).toBe('palette')
    expect(boundTo('shift+mod+p', 'newThread')).toBe('palette')
    expect(boundTo('mod+k', 'palette')).toBeUndefined()
  })

  it('drops what isn’t a command or a chord', () => {
    expect(
      readOverrides({ newThread: ['alt+mod+n', 'mod+'], nope: ['mod+x'], settings: 'mod+,' }),
    ).toEqual({ newThread: ['alt+mod+n'] })
    expect(readOverrides('junk')).toEqual({})
  })

  it('keeps keys chosen for Show Tasks under its old name', () => {
    expect(readOverrides({ showBoard: ['alt+mod+t'] })).toEqual({ showTasks: ['alt+mod+t'] })
  })

  it('takes keys from the command that had them', () => {
    expect(rebind('newThread', ['mod+k'])).toEqual({
      newThread: ['mod+k'],
      palette: ['mod+shift+p'],
    })
  })

  it('drops an override that matches the command’s own keys', () => {
    setKeyOverrides({ newThread: ['alt+mod+n'] })
    expect(rebind('newThread', ['mod+n'])).toEqual({})
    expect(rebind('find', [])).toEqual({ newThread: ['alt+mod+n'], find: [] })
  })
})
