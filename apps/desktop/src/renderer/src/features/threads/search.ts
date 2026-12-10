import type { Item } from '@ferro/protocol'

import { toolTarget } from './steps'
import type { Transcript } from './transcript'

/** One place the query shows up, in reading order. */
export interface SearchMatch {
  /** The scroller item holding it: the turn's prompt or its body. */
  anchor: string
  /** What holds it on screen, marked `data-search` there; a step's run opens to show it. */
  holder: string
  /** Which of the holder's matches this is, from 0. */
  nth: number
}

/** The id that marks a turn's prompt bubble as a search holder. */
export function promptHolder(turn: string): string {
  return `${turn}:prompt`
}

/** Every match of `query` in the text a thread shows: prompts, replies and what each step did. */
export function findMatches(transcript: Transcript, query: string, root: string): SearchMatch[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return []
  const matches: SearchMatch[] = []
  const add = (anchor: string, holder: string, text: string) => {
    const count = occurrences(text.toLowerCase(), needle)
    for (let nth = 0; nth < count; nth += 1) matches.push({ anchor, holder, nth })
  }
  for (const turn of transcript.turns) {
    add(turn.id, promptHolder(turn.id), turn.prompt)
    for (const item of turn.items) add(`${turn.id}:body`, item.id, searchable(item, root))
  }
  return matches
}

/** What an item shows that a search reads; reasoning stays out, as it's folded away. */
function searchable(item: Item, root: string): string {
  const { kind } = item
  if (kind.type === 'assistantMessage') return kind.text
  if (kind.type === 'tool') return [toolTarget(kind, root), kind.output ?? ''].join('\n')
  return ''
}

function occurrences(text: string, needle: string): number {
  let count = 0
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
    count += 1
  }
  return count
}
