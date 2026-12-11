import type { Attachment } from '@ferro/protocol'

import { showError } from '@/features/notices/show'

/** ferrod refuses more; saying so here saves sending it. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
const MEGABYTE = 1024 * 1024

/** Previews of images attached this session, by attachment id; after a restart chips show an icon. */
const previews = new Map<string, string>()

export function previewOf(attachment: Attachment): string | undefined {
  return previews.get(attachment.id)
}

/** Hands each file to ferrod to keep; returns the ones it kept, in order, saying why any wasn't. */
export async function attachFiles(files: readonly File[]): Promise<Attachment[]> {
  const kept = await Promise.all(files.map(attachFile))
  return kept.filter((attachment) => attachment !== null)
}

async function attachFile(file: File): Promise<Attachment | null> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    showError(
      `“${file.name}” is ${Math.round(file.size / MEGABYTE)} MB`,
      'Files up to 25 MB can be attached; mention a bigger one by its path.',
    )
    return null
  }
  try {
    const attachment = await window.ferro.request('attachment.add', {
      // A pasted screenshot comes without a useful name.
      name: file.name === '' || file.name === 'image.png' ? pastedName(file) : file.name,
      data: await base64(file),
    })
    if (file.type.startsWith('image/')) previews.set(attachment.id, URL.createObjectURL(file))
    return attachment
  } catch (error) {
    showError(`Couldn't attach “${file.name}”`, error instanceof Error ? error.message : '')
    return null
  }
}

function pastedName(file: File): string {
  const extension = file.type.split('/')[1] ?? 'png'
  const now = new Date()
  // Local time, the clock the user sees; `-` since `:` can't be in a macOS file name.
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join('.')
  return `Pasted ${stamp} at ${time}.${extension}`
}

function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      const url = typeof reader.result === 'string' ? reader.result : ''
      resolve(url.slice(url.indexOf(',') + 1))
    })
    reader.addEventListener('error', () => reject(reader.error ?? new Error('unreadable file')))
    reader.readAsDataURL(file)
  })
}
