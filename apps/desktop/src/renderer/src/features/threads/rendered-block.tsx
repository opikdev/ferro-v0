import { type ReactNode, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import { CodeSnippet } from '@/features/code/code-snippet'
import { languageNamed } from '@/features/code/highlight'

/** Past this many lines the source view folds, as other code does. */
const CODE_LINES = 24

/**
 * Code the thread can show as what it makes, a diagram or a page, with a switch to its source.
 * `view` is null when it can't be shown, and then the source is all there is.
 */
export function RenderedBlock({
  label,
  language,
  code,
  view,
}: {
  label: string
  language: string
  code: string
  view: ReactNode | null
}) {
  const [source, setSource] = useState(false)
  if (view === null || source) {
    return (
      <div className="mb-2.5">
        {view !== null && (
          <SwitchRow label={label} code={code} onSwitch={() => setSource(false)} to="Preview" />
        )}
        <CodeSnippet
          code={code}
          language={languageNamed(language)}
          label={view === null ? language : undefined}
          maxLines={CODE_LINES}
          description={`${label} source`}
        />
      </div>
    )
  }
  return (
    <CodeBlock className="mb-2.5">
      <CodeBlockHeader>
        <CodeBlockTitle>{label}</CodeBlockTitle>
        <CodeBlockActions>
          <Button variant="ghost" className="h-6 px-2 text-[12px]" onClick={() => setSource(true)}>
            Code
          </Button>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <div className="p-3">{view}</div>
    </CodeBlock>
  )
}

function SwitchRow({
  label,
  code,
  to,
  onSwitch,
}: {
  label: string
  code: string
  to: string
  onSwitch: () => void
}) {
  return (
    <div className="flex h-7 items-center gap-1 px-1 text-[11.5px] text-muted-foreground">
      <span className="flex-1">{label} source</span>
      <Button variant="ghost" className="h-6 px-2 text-[12px]" onClick={onSwitch}>
        {to}
      </Button>
      <CodeBlockCopyButton value={code} />
    </div>
  )
}
