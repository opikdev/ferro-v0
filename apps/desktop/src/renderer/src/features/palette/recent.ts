/** Where the palette keeps what the user picked, newest first. */
const STORAGE_KEY = 'ferro.palette.recent'
/** Enough to rank a working week's habits without growing forever. */
const KEPT = 30

/** The ids of items picked from the palette, newest first. */
export function recentPicks(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : []
  } catch {
    // A value another build wrote that isn't JSON starts the list over.
    return []
  }
}

export function rememberPick(id: string): void {
  const next = [id, ...recentPicks().filter((each) => each !== id)].slice(0, KEPT)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
}
