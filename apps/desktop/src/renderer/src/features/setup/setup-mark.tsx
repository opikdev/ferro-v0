import type { Provider } from '@ferro/protocol'
import { FunctionIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'

import { ProviderLogo } from '@/features/providers/provider-logo'

const MARK_PX = 52
/** From the mark's centre to each logo's. */
const ORBIT_PX = 46

/**
 * Ferro's ƒ, with each connected provider's logo on a slow orbit round it: what's connected, at
 * a glance. A logo joins the orbit as its provider connects.
 */
export function SetupMark({ connected }: { connected: readonly Provider[] }) {
  return (
    <div className="relative mx-auto mb-4 size-26">
      <div aria-hidden className="orbit absolute inset-0">
        {connected.map((provider, index) => {
          const angle = (index / connected.length) * 2 * Math.PI - Math.PI / 2
          return (
            <span
              key={provider}
              style={{
                left: `calc(50% + ${Math.cos(angle) * ORBIT_PX}px)`,
                top: `calc(50% + ${Math.sin(angle) * ORBIT_PX}px)`,
              }}
              className="orbit-join absolute grid size-5.5 -translate-1/2 place-items-center rounded-full bg-raised ring-1 ring-border transition-[left,top] duration-500"
            >
              <ProviderLogo provider={provider} className="orbit-upright size-3" />
            </span>
          )
        })}
      </div>
      <HugeiconsIcon
        icon={FunctionIcon}
        size={MARK_PX}
        strokeWidth={2}
        aria-hidden
        className="absolute inset-0 m-auto text-primary"
      />
    </div>
  )
}
