/** Input sent in one request at most; a big paste goes in pieces, so the socket never stalls. */
export const MAX_WRITE_CHARS = 4096

/** Splits `data` into pieces of at most `size` characters without cutting a character in two. */
export function chunks(data: string, size = MAX_WRITE_CHARS): string[] {
  const pieces: string[] = []
  let start = 0
  while (start < data.length) {
    let end = Math.min(start + size, data.length)
    // A UTF-16 surrogate pair is one character; its halves must go together.
    const last = data.charCodeAt(end - 1)
    if (end < data.length && last >= 0xd800 && last <= 0xdbff) end -= 1
    pieces.push(data.slice(start, end))
    start = end
  }
  return pieces
}

/**
 * Sends a terminal's input in the order it was typed: each write waits for the one before, and a
 * paste goes in pieces. A failed write drops what was queued behind it, as the terminal is gone.
 */
export function inputWriter(
  send: (data: string) => Promise<unknown>,
  onError: (error: unknown) => void,
): (data: string) => void {
  let queue: Promise<void> = Promise.resolve()
  let failed = false
  return (data) => {
    queue = queue.then(async () => {
      if (failed) return undefined
      try {
        // Each piece waits for the one before, so the program reads them in order.
        await chunks(data).reduce<Promise<unknown>>(
          (sent, piece) => sent.then(() => send(piece)),
          Promise.resolve(),
        )
      } catch (error) {
        failed = true
        onError(error)
      }
      return undefined
    })
  }
}
