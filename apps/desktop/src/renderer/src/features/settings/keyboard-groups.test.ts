import { describe, expect, it } from 'vitest'

import { COMMANDS } from '../../../../shared/commands'
import { KEY_GROUPS, NUMBERED_TABS } from './keyboard-groups'

describe('KEY_GROUPS', () => {
  it('lists every command once', () => {
    const listed = [...KEY_GROUPS.flatMap((group) => group.ids), ...NUMBERED_TABS]
    expect(listed.toSorted()).toEqual(Object.keys(COMMANDS).toSorted())
  })
})
