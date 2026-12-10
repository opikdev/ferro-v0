import type { ThemedToken } from 'shiki/core'

const ITALIC = 1
const BOLD = 2

/** One highlighted line; plain `text` until its tokens arrive. */
export function CodeTokens({ tokens, text }: { tokens: ThemedToken[] | undefined; text: string }) {
  if (!tokens) return text
  return tokens.map((token) => (
    <span
      key={token.offset}
      style={{
        color: token.color,
        fontStyle: token.fontStyle !== undefined && token.fontStyle & ITALIC ? 'italic' : undefined,
        fontWeight: token.fontStyle !== undefined && token.fontStyle & BOLD ? 600 : undefined,
      }}
    >
      {token.content}
    </span>
  ))
}
