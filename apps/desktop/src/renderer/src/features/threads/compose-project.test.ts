import type { Project } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { NO_PROJECT, composeTarget } from './compose-project'

function project(id: string, scratch = false): Project {
  return {
    id,
    name: id,
    color: 'sky',
    letters: 'P',
    path: `/p/${id}`,
    defaultBranch: null,
    addedAt: 0,
    trust: 'notNeeded',
    missing: false,
    scratch,
  }
}

const scratch = project('scratch', true)
const app = project('app')
const site = project('site')

describe('composeTarget', () => {
  it('starts in the picked project', () => {
    expect(composeTarget([scratch, app, site], 'site', 'app')).toBe(site)
  })

  it('starts with no project when that was picked, or last used', () => {
    expect(composeTarget([app], NO_PROJECT, 'app')).toBeUndefined()
    expect(composeTarget([scratch, app], null, 'scratch')).toBeUndefined()
  })

  it('falls back to the first added project, never No project', () => {
    expect(composeTarget([scratch, app, site], null, undefined)).toBe(app)
    expect(composeTarget([scratch], null, undefined)).toBeUndefined()
  })
})
