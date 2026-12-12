import type { Fit, ProviderReadiness } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { misfit } from './fit'

const claude = (fit: Fit): ProviderReadiness => ({
  provider: 'claude',
  version: '2.0.0',
  signedIn: 'yes',
  plan: null,
  account: null,
  fit,
  path: '/usr/local/bin/claude',
  managed: false,
})

describe('a CLI version that won’t do', () => {
  it('says nothing when the version works', () => {
    expect(misfit(claude({ kind: 'works' }))).toBeNull()
  })

  it('names the version and what Ferro needs', () => {
    expect(misfit(claude({ kind: 'tooOld', minimum: '2.1.0' }))).toBe(
      '2.0.0 is too old, needs 2.1.0',
    )
    expect(misfit(claude({ kind: 'broken' }))).toBe("2.0.0 doesn't work with Ferro")
  })
})
