import { Image01Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useFetched } from '@/features/daemon/use-fetched'
import { revealFile } from '@/features/files/store'

import { resolvePath, useThreadFiles } from './thread-files'

const WEB = /^https?:\/\//
const INLINE = /^data:image\//
const IMAGE_CLASS = 'my-1 max-h-90 max-w-full rounded-lg'

/**
 * An image in the agent's Markdown. Worktree files and inline data show; a web image waits for a
 * click, as loading it could tell any server what the thread holds.
 */
export function MarkdownImage({ src, alt }: { src: string; alt: string }) {
  if (INLINE.test(src)) return <img src={src} alt={alt} className={IMAGE_CLASS} />
  if (WEB.test(src)) return <WebImage src={src} alt={alt} />
  return <WorktreeImage src={src} alt={alt} />
}

function WebImage({ src, alt }: { src: string; alt: string }) {
  const [shown, setShown] = useState(false)
  if (shown) return <img src={src} alt={alt} className={IMAGE_CLASS} />
  return (
    <Button variant="secondary" className="my-1 h-7 gap-1.5 px-2.5" onClick={() => setShown(true)}>
      <Icon icon={Image01Icon} />
      Show image from {new URL(src).host}
    </Button>
  )
}

function WorktreeImage({ src, alt }: { src: string; alt: string }) {
  const files = useThreadFiles()
  const path = files && resolvePath(src, files.root, files.paths)
  const read = useFetched(
    files && path ? `${files.thread}:${path}` : null,
    () => window.ferro.request('files.read', { thread: files?.thread ?? '', path: path ?? '' }),
    0,
  )
  const content = read.state === 'ready' ? read.value : null
  if (!files || !path || content?.type !== 'image') {
    return <span className="text-muted-foreground">{alt || src}</span>
  }
  return (
    <Button
      variant="link"
      aria-label={`Open ${path}`}
      onClick={() => revealFile(files.thread, path)}
      className="block h-auto cursor-zoom-in p-0"
    >
      <img src={`data:${content.mime};base64,${content.data}`} alt={alt} className={IMAGE_CLASS} />
    </Button>
  )
}
