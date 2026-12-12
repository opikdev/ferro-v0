import type { ProviderReadiness } from '@ferro/protocol'

/** Why a CLI version that's here won't do, in a few words; `null` when it works. */
export function misfit(provider: ProviderReadiness): string | null {
  const { fit, version } = provider
  if (fit.kind === 'tooOld') return `${version} is too old, needs ${fit.minimum}`
  if (fit.kind === 'broken') return `${version} doesn't work with Ferro`
  return null
}
