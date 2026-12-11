import { useEffect, useState } from 'react'

import { addFolder } from './store'

/** Whether a drag carries files from Finder, rather than text or a card. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false
}

/**
 * A folder dropped anywhere outside the composer becomes a project. The composer takes files
 * dropped on it as attachments and stops them reaching here.
 */
export function FolderDrop() {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const onOver = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      // Over the composer, files are attachments.
      setOver(!event.defaultPrevented)
      event.preventDefault()
    }
    const onLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setOver(false)
    }
    const onDrop = (event: DragEvent) => {
      setOver(false)
      if (!carriesFiles(event) || event.defaultPrevented) return
      event.preventDefault()
      const files = [...(event.dataTransfer?.files ?? [])]
      // A folder comes through as a file with no type; ferrod says if it isn't one.
      for (const file of files.filter((each) => each.type === '')) {
        const path = window.ferro.pathOf(file)
        if (path !== '') void addFolder(path)
      }
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [])
  if (!over) return null
  return (
    <div className="pointer-events-none fixed inset-1.5 z-dialog flex items-center justify-center rounded-2xl border-2 border-dashed border-border bg-scrim text-[14px] text-foreground">
      Drop a folder to add it as a project
    </div>
  )
}
