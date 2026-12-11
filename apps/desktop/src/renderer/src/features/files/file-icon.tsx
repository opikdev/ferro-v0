import { cn } from '@/lib/utils'

import { fileIconName, folderIconName } from './file-icons'
import sprite from './icons/sprite.svg?raw'

const SPRITE_ID = 'file-icon-sprite'

/** Puts every file icon in the page once, so each `FileIcon` is a light `<use>`. */
export function mountFileIcons(): void {
  if (document.getElementById(SPRITE_ID)) return
  const holder = document.createElement('div')
  holder.id = SPRITE_ID
  holder.hidden = true
  holder.innerHTML = sprite
  document.body.append(holder)
}

/** A file's or folder's material icon, 16px, by name as material-icon-theme picks it. */
export function FileIcon({
  name,
  folder,
  className,
}: {
  name: string
  /** Draws a folder, open or closed, instead of a file. */
  folder?: 'open' | 'closed' | undefined
  className?: string
}) {
  const icon = folder ? folderIconName(name, folder === 'open') : fileIconName(name)
  return (
    <svg aria-hidden className={cn('size-4 flex-none', className)}>
      <use href={`#file-icon-${icon}`} />
    </svg>
  )
}
