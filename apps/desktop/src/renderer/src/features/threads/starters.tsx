import { focusComposer } from './composer-focus'
import type { DraftKey } from './drafts'
import { setDraft } from './drafts'

/** Things worth asking any codebase, for a first thread. */
const STARTERS = [
  'Explain how this codebase is organised',
  'Find a bug and fix it',
  'Add tests for the riskiest module',
] as const

/** Before the first thread: a few prompts that fill the composer, to edit or send. */
export function Starters({ draft }: { draft: DraftKey }) {
  return (
    <div className="flex w-[min(680px,100%)] animate-in flex-wrap justify-center gap-1.5 duration-500 fade-in-0 slide-in-from-bottom-1">
      {STARTERS.map((prompt) => (
        <button
          key={prompt}
          type="button"
          onClick={() => {
            setDraft(draft, prompt)
            focusComposer(draft)
          }}
          className="h-7.5 rounded-full px-3 text-subtle-foreground ring-1 ring-border hover:bg-hover hover:text-foreground"
        >
          {prompt}
        </button>
      ))}
    </div>
  )
}
