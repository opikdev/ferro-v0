import type { ProjectId } from '@ferro/protocol'
import { FunctionIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'

import { Button } from '@/components/ui/button'

import { type Step, StepView } from './steps'

const MARK_PX = 56

/**
 * What's in the way of the first thread, in place of the composer: Ferro's ƒ, then the step.
 * It stays after the step is done until the user moves on, so connecting a second provider
 * doesn't get cut off.
 */
export function SetupScreen({
  step,
  project,
  onContinue,
}: {
  /** `null` once nothing is in the way. */
  step: Step | null
  project: ProjectId | null
  onContinue: () => void
}) {
  return (
    <div className="flex w-full max-w-[440px] flex-col text-center [&_[data-slot=step-actions]]:justify-center [&_h3]:text-[22px] [&_h3]:font-medium [&_h3]:tracking-[-0.02em] [&_h3+p]:mt-1.5 [&_h3+p]:text-[14px] [&_h3+p]:text-balance">
      <HugeiconsIcon
        icon={FunctionIcon}
        size={MARK_PX}
        strokeWidth={2}
        aria-hidden
        className="mx-auto mb-5 text-primary"
      />
      <section aria-label="Setup" aria-live="polite">
        <StepView step={step ?? 'provider'} project={project} />
      </section>
      {step === null && (
        <div className="mt-6 flex justify-center">
          <Button
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the one thing left to do here
            autoFocus
            onClick={onContinue}
          >
            Continue
          </Button>
        </div>
      )}
    </div>
  )
}
