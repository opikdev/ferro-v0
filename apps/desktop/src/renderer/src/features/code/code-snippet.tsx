import { type ReactNode, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block'

import { CodeTokens } from './code-tokens'
import { useHighlightIn } from './use-highlight'

/** Which end of long code stays in view: the start of a file, the end of a command's output. */
export type Keep = 'start' | 'end'

interface SnippetProps {
  code: string
  /** A Shiki language id, from `languageNamed`; plain text without one. */
  language?: string | undefined
  /** Named in a header above the code; without one, copy floats over its corner. */
  label?: string | undefined
  size?: 'default' | 'sm'
  maxLines: number
  keep?: Keep
  variant?: 'default' | 'destructive'
  /** Says what the code is to a screen reader, such as "Output of pnpm test". */
  description: string
}

/** Code in the thread: highlighted, copyable, and folded past `maxLines`. */
export function CodeSnippet({
  code,
  language,
  label,
  size = 'default',
  maxLines,
  keep = 'start',
  variant = 'default',
  description,
}: SnippetProps) {
  const text = code.replace(/\n$/, '')
  const tokens = useHighlightIn(text, language)
  const lines = text.split('\n')
  const fold = useFold(lines.length, maxLines, keep)
  const copy = <CodeBlockCopyButton value={text} />
  return (
    <CodeBlock size={size} variant={variant}>
      {label ? (
        <CodeBlockHeader>
          <CodeBlockTitle>{label}</CodeBlockTitle>
          <CodeBlockActions>{copy}</CodeBlockActions>
        </CodeBlockHeader>
      ) : (
        <CodeBlockActions>{copy}</CodeBlockActions>
      )}
      {fold.hidden > 0 && keep === 'end' && <FoldButton fold={fold} />}
      <CodeBlockContent aria-label={description}>
        {fold.range(lines).map(([line, index]) => (
          <CodeBlockLine key={index}>
            <CodeTokens tokens={tokens?.[index]} text={line} />
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
      {fold.hidden > 0 && keep === 'start' && <FoldButton fold={fold} />}
    </CodeBlock>
  )
}

type DiffKind = 'added' | 'removed' | 'hunk' | 'context'

/** An edit's unified diff, its file headers dropped since the row above names the file. */
export function DiffSnippet({
  diff,
  maxLines,
  description,
}: {
  diff: string
  maxLines: number
  description: string
}) {
  const lines = diffLines(diff)
  const fold = useFold(lines.length, maxLines, 'start')
  return (
    <CodeBlock size="sm">
      <CodeBlockActions>
        <CodeBlockCopyButton value={diff} />
      </CodeBlockActions>
      <CodeBlockContent aria-label={description}>
        {fold.range(lines).map(([line, index]) =>
          line.kind === 'hunk' ? (
            <CodeBlockLine key={index} className="text-muted-foreground">
              {line.text}
            </CodeBlockLine>
          ) : (
            <CodeBlockLine key={index} variant={line.kind === 'context' ? 'default' : line.kind}>
              {line.text}
            </CodeBlockLine>
          ),
        )}
      </CodeBlockContent>
      {fold.hidden > 0 && <FoldButton fold={fold} />}
    </CodeBlock>
  )
}

export function diffLines(diff: string): { kind: DiffKind; text: string }[] {
  return diff
    .replace(/\n$/, '')
    .split('\n')
    .filter((line) => !line.startsWith('--- ') && !line.startsWith('+++ '))
    .map((line) => {
      if (line.startsWith('@@')) return { kind: 'hunk', text: line }
      const text = line.slice(1)
      if (line.startsWith('+')) return { kind: 'added', text }
      if (line.startsWith('-')) return { kind: 'removed', text }
      return { kind: 'context', text }
    })
}

interface Fold {
  hidden: number
  keep: Keep
  expand: () => void
  range: <T>(lines: readonly T[]) => [T, number][]
}

function useFold(count: number, maxLines: number, keep: Keep): Fold {
  const [expanded, setExpanded] = useState(false)
  const hidden = expanded || count <= maxLines ? 0 : count - maxLines
  return {
    hidden,
    keep,
    expand: () => setExpanded(true),
    range: (lines) => {
      const indexed = lines.map((line, index): [(typeof lines)[number], number] => [line, index])
      if (hidden === 0) return indexed
      return keep === 'start' ? indexed.slice(0, maxLines) : indexed.slice(hidden)
    },
  }
}

function FoldButton({ fold }: { fold: Fold }): ReactNode {
  const noun = fold.hidden === 1 ? 'line' : 'lines'
  const label =
    fold.keep === 'start'
      ? `Show ${fold.hidden} more ${noun}`
      : `Show ${fold.hidden} earlier ${noun}`
  const button = (
    <Button
      variant="link"
      onClick={fold.expand}
      className="h-auto rounded-xs p-0 font-sans text-[11.5px] font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {label}
    </Button>
  )
  return fold.keep === 'start' ? (
    <CodeBlockFooter>{button}</CodeBlockFooter>
  ) : (
    <CodeBlockHeader>{button}</CodeBlockHeader>
  )
}
