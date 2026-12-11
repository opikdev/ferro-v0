/** The text around the caret when dictation began; what's heard goes between. */
export interface Anchor {
  before: string
  after: string
}

/**
 * Puts `heard` between the text around it, a space on each side where words would touch; the
 * caret goes right after the last word heard.
 */
export function placeDictated(anchor: Anchor, heard: string): { text: string; caret: number } {
  const lead = heard !== '' && /\S$/.test(anchor.before) ? ' ' : ''
  const trail = heard !== '' && /^\S/.test(anchor.after) ? ' ' : ''
  const head = `${anchor.before}${lead}${heard}`
  return { text: `${head}${trail}${anchor.after}`, caret: head.length }
}
