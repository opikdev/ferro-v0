import type { FileContent } from '@ferro/protocol'

import { CodeTokens } from '@/features/code/code-tokens'
import { useHighlight } from '@/features/code/use-highlight'

/**
 * Lines go in blocks the browser can skip laying out while off screen, so a long file opens as
 * fast as a short one.
 */
const LINES_PER_BLOCK = 200
const LINE_HEIGHT_PX = 19

/** A text file with line numbers, highlighted once its language loads. */
export function FileViewer({ path, content }: { path: string; content: FileContent }) {
  if (content.type === 'binary') {
    return <p className="py-6 text-center text-muted-foreground">This is a binary file.</p>
  }
  if (content.type === 'image') {
    return (
      <div className="grid place-items-center p-4">
        <img
          src={`data:${content.mime};base64,${content.data}`}
          alt={path}
          className="max-h-full max-w-full rounded-md bg-[repeating-conic-gradient(var(--hover)_0_25%,transparent_0_50%)] bg-size-[16px_16px]"
        />
      </div>
    )
  }
  return <TextFile path={path} text={content.text} truncated={content.truncated} />
}

function TextFile({ path, text, truncated }: { path: string; text: string; truncated: boolean }) {
  const lines = (text.endsWith('\n') ? text.slice(0, -1) : text)
    .split('\n')
    .map((line, index) => ({ number: index + 1, text: line }))
  const tokens = useHighlight(text, path)
  const blocks = Array.from({ length: Math.ceil(lines.length / LINES_PER_BLOCK) }, (_, index) =>
    lines.slice(index * LINES_PER_BLOCK, (index + 1) * LINES_PER_BLOCK),
  )
  const gutter = `${String(lines.length).length + 1}ch`

  return (
    <div className="font-mono text-[12px] leading-[19px] tracking-normal">
      {blocks.map((block) => (
        <div
          key={block[0]?.number}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: `auto ${block.length * LINE_HEIGHT_PX}px`,
          }}
        >
          {block.map((line) => (
            <div key={line.number} className="flex">
              <span
                style={{ width: gutter }}
                className="flex-none pr-3 text-right text-muted-foreground select-none"
              >
                {line.number}
              </span>
              <span className="min-w-0 break-all whitespace-pre-wrap select-text">
                <CodeTokens tokens={tokens?.[line.number - 1]} text={line.text} />
              </span>
            </div>
          ))}
        </div>
      ))}
      {truncated && (
        <p className="py-3 font-sans text-muted-foreground">
          The rest of this file is too long to show here.
        </p>
      )}
    </div>
  )
}
