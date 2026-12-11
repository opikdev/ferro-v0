const KILOBYTE = 1024
const MEGABYTE = KILOBYTE * KILOBYTE

/** A size as people read it: `1.2 MB`, `840 KB`, `12 bytes`. */
export function bytes(size: number): string {
  if (size >= MEGABYTE) return `${(size / MEGABYTE).toFixed(1).replace(/\.0$/, '')} MB`
  if (size >= KILOBYTE) return `${Math.round(size / KILOBYTE)} KB`
  return `${size} ${size === 1 ? 'byte' : 'bytes'}`
}
