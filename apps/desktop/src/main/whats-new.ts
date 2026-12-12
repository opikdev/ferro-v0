import { readFileSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { app } from 'electron'

import type { WhatsNew } from '../shared/api'

/** The notes of the version downloaded last, kept until that version has started once. */
const FILE = 'whats-new.json'

/** A release's notes as the feed gives them: text or HTML, or one entry per version skipped. */
type ReleaseNotes = string | readonly { version: string; note: string | null }[] | null | undefined

/** The notes as plain text: tags dropped, entities read, blank runs closed up. */
export function notesText(notes: ReleaseNotes): string {
  if (notes === null || notes === undefined) return ''
  const html = typeof notes === 'string' ? notes : notes.map((each) => each.note ?? '').join('\n\n')
  return html
    .replaceAll(/<\/(p|li|h[1-6])>|<br\s*\/?>/gi, '\n')
    .replaceAll(/<li[^>]*>/gi, '• ')
    .replaceAll(/<[^>]+>/g, '')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()
}

/** What `saved` says is new, if it is about the version running now. */
export function pendingFor(saved: unknown, running: string): WhatsNew | null {
  if (typeof saved !== 'object' || saved === null) return null
  const version = 'version' in saved ? saved.version : undefined
  const notes = 'notes' in saved ? saved.notes : undefined
  if (version !== running || typeof notes !== 'string') return null
  return { version, notes }
}

export async function saveWhatsNew(version: string, notes: ReleaseNotes): Promise<void> {
  await writeFile(filePath(), `${JSON.stringify({ version, notes: notesText(notes) })}\n`)
}

/** What's new in the version running now, if it just updated and the user hasn't seen it. */
export function readWhatsNew(): WhatsNew | null {
  try {
    return pendingFor(JSON.parse(readFileSync(filePath(), 'utf8')), app.getVersion())
  } catch {
    // No update since the last start, or a damaged file: nothing to tell.
    return null
  }
}

export async function clearWhatsNew(): Promise<void> {
  await rm(filePath(), { force: true })
}

function filePath(): string {
  return join(app.getPath('userData'), FILE)
}
