import type { CSSProperties } from 'react'

import type { Rect } from './rects'
import { GAP_PX } from './room'

/** Shares this close to an edge count as at it. */
const EDGE = 1e-6

/** Places a box given as shares of the workspace, leaving half a gap on each side it shares. */
export function boxStyle(rect: Rect): CSSProperties {
  const half = GAP_PX / 2
  const left = rect.x > EDGE ? half : 0
  const right = rect.x + rect.w < 1 - EDGE ? half : 0
  const top = rect.y > EDGE ? half : 0
  const bottom = rect.y + rect.h < 1 - EDGE ? half : 0
  return {
    left: `calc(${rect.x * 100}% + ${left}px)`,
    top: `calc(${rect.y * 100}% + ${top}px)`,
    width: `max(0px, calc(${rect.w * 100}% - ${left + right}px))`,
    height: `max(0px, calc(${rect.h * 100}% - ${top + bottom}px))`,
  }
}
