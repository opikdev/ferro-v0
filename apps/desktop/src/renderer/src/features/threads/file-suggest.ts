import type { WorktreeFile } from '@ferro/protocol'

import { rankFiles } from './mentions'
import type { Suggestion } from './suggestions'
import type { Suggest } from './use-suggestions'

/** `@` offers `files`, changed ones first; other triggers fall to `rest`. */
export function fileSuggest(files: readonly WorktreeFile[], rest?: Suggest): Suggest {
  return (token) => {
    if (token.trigger !== '@') return rest?.(token) ?? null
    return {
      label: 'Files',
      items: rankFiles(files, token.query).map(fileRow),
      empty: 'No file matches.',
    }
  }
}

function fileRow(file: WorktreeFile): Suggestion {
  const slash = file.path.lastIndexOf('/')
  const name = file.path.slice(slash + 1)
  return {
    id: file.path,
    label: name,
    ...(slash > 0 && { detail: file.path.slice(0, slash) }),
    fileIcon: name,
    ...(file.status && { tag: 'Changed' }),
    insert: `@${file.path}`,
  }
}
