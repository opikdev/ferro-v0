import {
  type PointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '@/lib/utils'

export interface DiagramSize {
  width: number
  height: number
}

const VIEW_BOX = /viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)"/

/** The size Mermaid drew it at, which an SVG image doesn't report on its own. */
export function diagramSize(svg: string): DiagramSize | null {
  const [, width, height] = svg.match(VIEW_BOX) ?? []
  const size = { width: Number(width), height: Number(height) }
  return size.width > 0 && size.height > 0 ? size : null
}

/** Zoom counts from the fitted view, 1, up to this many times it. */
export const MAX_ZOOM = 6
const ZOOM_STEP = 1.5
/** A trackpad pinch's wheel delta per doubling of the zoom. */
const PINCH_DOUBLING = 100

export function zoomed(zoom: number, by: number): number {
  return Math.min(MAX_ZOOM, Math.max(1, zoom * by))
}

export const zoomIn = (zoom: number) => zoomed(zoom, ZOOM_STEP)
export const zoomOut = (zoom: number) => zoomed(zoom, 1 / ZOOM_STEP)

function useBoxSize(ref: RefObject<HTMLElement | null>): DiagramSize {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    // The room inside its padding, where the diagram goes.
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

/**
 * A diagram fitted to its box at zoom 1, and larger past it, where dragging moves it around.
 * With `height` the box is as tall as the fitted diagram, up to it; without, it fills its parent.
 */
export function DiagramCanvas({
  src,
  size,
  zoom,
  height,
  largest = 1,
  onZoom,
  className,
}: {
  src: string
  size: DiagramSize
  zoom: number
  height?: number
  /** How far the fitted view may enlarge a small diagram. */
  largest?: number
  /** Lets a trackpad pinch zoom too. */
  onZoom?: (zoom: number) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const room = useBoxSize(box)
  const fit = Math.min(room.width / size.width, (height ?? room.height) / size.height, largest)
  const scale = fit * zoom
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const shown = useRef(zoom)

  // Zooms about the middle of what's in view, not the top-left corner.
  useLayoutEffect(() => {
    const element = box.current
    if (!element || shown.current === zoom) return
    const by = zoom / shown.current
    shown.current = zoom
    element.scrollLeft =
      (element.scrollLeft + element.clientWidth / 2) * by - element.clientWidth / 2
    element.scrollTop =
      (element.scrollTop + element.clientHeight / 2) * by - element.clientHeight / 2
  }, [zoom])

  // React's wheel listener is passive, and a pinch has to stop the page zooming instead.
  useEffect(() => {
    const element = box.current
    if (!element || !onZoom) return
    const pinch = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      onZoom(zoomed(shown.current, 2 ** (-event.deltaY / PINCH_DOUBLING)))
    }
    element.addEventListener('wheel', pinch, { passive: false })
    return () => element.removeEventListener('wheel', pinch)
  }, [onZoom])

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    const element = box.current
    if (!element || event.button !== 0 || zoom === 1) return
    element.setPointerCapture(event.pointerId)
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
    }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const element = box.current
    if (!element || !drag.current) return
    element.scrollLeft = drag.current.left - (event.clientX - drag.current.x)
    element.scrollTop = drag.current.top - (event.clientY - drag.current.y)
  }

  return (
    <div
      ref={box}
      onPointerDown={grab}
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      style={height === undefined ? undefined : { height: size.height * fit }}
      className={cn(
        'overflow-auto overscroll-contain',
        zoom > 1 && 'cursor-grab active:cursor-grabbing',
        className,
      )}
    >
      <div className="grid min-h-full w-max min-w-full place-items-center">
        {/* As an image the drawing is inert: nothing in it can run or reach the page. */}
        <img
          src={src}
          alt="Diagram"
          draggable={false}
          style={{ width: size.width * scale, height: size.height * scale }}
          className="max-w-none select-none"
        />
      </div>
    </div>
  )
}
