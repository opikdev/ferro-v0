import { EXTENSIONS, FILE_NAMES, FOLDERS } from './icons/table'

const DEFAULT_FILE = 'file'
const FOLDER: readonly [string, string] = ['folder', 'folder-open']

/** The material icon a file shows, as the theme picks it: by name, then by its longest extension. */
export function fileIconName(name: string): string {
  const lower = name.toLowerCase()
  const known = FILE_NAMES[lower]
  if (known) return known
  // The longest extension wins, so `app.test.ts` is a test before it's TypeScript.
  for (let dot = lower.indexOf('.'); dot !== -1; dot = lower.indexOf('.', dot + 1)) {
    const icon = EXTENSIONS[lower.slice(dot + 1)]
    if (icon) return icon
  }
  return DEFAULT_FILE
}

export function folderIconName(name: string, open: boolean): string {
  const [closed, opened] = FOLDERS[name.toLowerCase()] ?? FOLDER
  return open ? opened : closed
}
