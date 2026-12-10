import { describe, expect, it, vi } from 'vitest'

import { isReachable } from './window-state'

vi.mock('electron', () => ({ app: {}, screen: {} }))

const laptop = { x: 0, y: 25, width: 1512, height: 920 }
const monitor = { x: 1512, y: 0, width: 2560, height: 1415 }

describe('isReachable', () => {
  it('brings a window back to a display it is on', () => {
    expect(isReachable({ x: 100, y: 100, width: 1280, height: 820 }, [laptop])).toBe(true)
  })

  it('opens a fresh window when its display is gone', () => {
    expect(isReachable({ x: 2000, y: 200, width: 1280, height: 820 }, [laptop])).toBe(false)
    expect(isReachable({ x: 2000, y: 200, width: 1280, height: 820 }, [laptop, monitor])).toBe(true)
  })

  it('needs a corner big enough to grab, not a sliver', () => {
    expect(isReachable({ x: 1450, y: 100, width: 800, height: 600 }, [laptop])).toBe(false)
    expect(isReachable({ x: 1400, y: 100, width: 800, height: 600 }, [laptop])).toBe(true)
  })
})
