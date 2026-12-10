import { useEffect, useState } from 'react'

import type { EditorId } from '../../../../shared/api'

/** Asked once: which editors are installed doesn't change while Ferro runs. */
let installed: Promise<EditorId[]> | undefined

export function useEditors(): readonly EditorId[] {
  const [editors, setEditors] = useState<readonly EditorId[]>([])
  useEffect(() => {
    installed ??= window.ferro.editors()
    let live = true
    void installed.then((found) => live && setEditors(found))
    return () => {
      live = false
    }
  }, [])
  return editors
}
