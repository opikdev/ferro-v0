export interface Device {
  id: string
  name: string
  width: number
  height: number
}

/** Screens to try a page at; `responsive` fills the card. */
export const DEVICES: readonly Device[] = [
  { id: 'iphone-se', name: 'iPhone SE', width: 375, height: 667 },
  { id: 'iphone-15', name: 'iPhone 15', width: 393, height: 852 },
  { id: 'ipad', name: 'iPad', width: 820, height: 1180 },
  { id: 'laptop', name: 'Laptop', width: 1280, height: 800 },
]

export const RESPONSIVE = 'responsive'

/** Room kept around a device's page so it reads as a screen, not the whole card. */
export const DEVICE_MARGIN = 16

export interface Fitted {
  /** The element's size on screen. */
  width: number
  height: number
  /** How much the page is zoomed out to fit, at most 1, so it never scrolls sideways. */
  scale: number
}

/** A device's screen, turned if `rotated`, shrunk to fit `room` but never grown. */
export function fitDevice(
  device: Pick<Device, 'width' | 'height'>,
  rotated: boolean,
  room: { width: number; height: number },
): Fitted {
  const width = rotated ? device.height : device.width
  const height = rotated ? device.width : device.height
  const fit = Math.min(
    1,
    (room.width - DEVICE_MARGIN * 2) / width,
    (room.height - DEVICE_MARGIN * 2) / height,
  )
  const scale = Math.max(0.1, Math.floor(fit * 100) / 100)
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale }
}
