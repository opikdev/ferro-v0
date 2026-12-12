import { type RefObject, useEffect, useRef } from 'react'

interface Motion {
  count: number
  /** Pixels a second. */
  speed: number
  /** Streak length in pixels; 0 draws a mote. */
  tail: number
  glow: number
  /** Brightness of the band rolling toward the thumb. */
  wave: number
}

/** How each level moves, calm to fierce: Low drifts, Max streams. */
const MOTION: readonly Motion[] = [
  { count: 6, speed: 6, tail: 0, glow: 0.3, wave: 0 },
  { count: 11, speed: 16, tail: 4, glow: 0.45, wave: 0.05 },
  { count: 17, speed: 30, tail: 8, glow: 0.55, wave: 0.08 },
  { count: 25, speed: 52, tail: 13, glow: 0.68, wave: 0.11 },
  { count: 36, speed: 82, tail: 19, glow: 0.82, wave: 0.15 },
]

/** The thumb's width; the fill ends at its centre. */
const THUMB_PX = 22
const WAVE_PX = 90
/** How much of the gap to a new level closes each 60th of a second. */
const EASE = 0.07
const HOT_TINTS = ['--attention', '--review'] as const

type Tint = '--effort' | (typeof HOT_TINTS)[number]

interface Spark {
  x: number
  /** Where it sits across the track, 0 to 1. */
  lane: number
  size: number
  pace: number
  phase: number
  tint: Tint
}

/**
 * Draws light, on the returned canvas, flowing along the effort slider's fill into its thumb. `heat` (0 for Low to 4 for
 * Max) sets how many sparks there are and how fast they stream, and a change eases in, so stepping
 * up a level speeds the flow rather than restarting it. Colours come from the canvas's `--effort`;
 * Max mixes in the hot hues beside it. Draws still frames when the user asks for less motion.
 */
export function useSparks(heat: number, filled: number): RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement>(null)
  const target = useRef({ heat, filled })
  const redraw = useRef<(() => void) | null>(null)

  useEffect(() => {
    target.current = { heat, filled }
    redraw.current?.()
  }, [heat, filled])

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    const style = getComputedStyle(element)
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const now = { ...target.current }
    const sparks: Spark[] = []
    let width = 0
    let height = 0

    const resize = () => {
      const ratio = window.devicePixelRatio || 1
      width = element.clientWidth
      height = element.clientHeight
      element.width = Math.round(width * ratio)
      element.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    const motion = (): Motion => {
      const low = MOTION[Math.floor(now.heat)] ?? MOTION[0]!
      const high = MOTION[Math.ceil(now.heat)] ?? low
      const mix = now.heat - Math.floor(now.heat)
      const lerp = (key: keyof Motion) => low[key] + (high[key] - low[key]) * mix
      return {
        count: lerp('count'),
        speed: lerp('speed'),
        tail: lerp('tail'),
        glow: lerp('glow'),
        wave: lerp('wave'),
      }
    }
    // Low has almost no fill, so its motes wander the whole track until the heat rises.
    const end = () => {
      const stop = THUMB_PX / 2 + (width - THUMB_PX) * now.filled
      return width + (stop - width) * Math.min(now.heat, 1)
    }
    const spawn = (anywhere: boolean): Spark => {
      const hot = Math.random() < Math.max(0, now.heat - 3) * 0.6
      return {
        x: anywhere ? Math.random() * end() : -Math.random() * 24,
        lane: 0.18 + Math.random() * 0.64,
        size: 0.55 + Math.random() * (0.6 + now.heat * 0.18),
        pace: 0.6 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        tint: hot ? HOT_TINTS[Math.floor(Math.random() * HOT_TINTS.length)]! : '--effort',
      }
    }

    const draw = (time: number, step: number) => {
      const blend = still ? 1 : 1 - (1 - EASE) ** (step * 60)
      now.heat += (target.current.heat - now.heat) * blend
      now.filled += (target.current.filled - now.filled) * blend
      const move = motion()
      const count = Math.round(move.count)
      while (sparks.length < count) sparks.push(spawn(true))
      sparks.length = count
      const colors: Record<Tint, string> = {
        '--effort': style.getPropertyValue('--effort').trim(),
        '--attention': style.getPropertyValue('--attention').trim(),
        '--review': style.getPropertyValue('--review').trim(),
      }

      context.clearRect(0, 0, width, height)
      const stop = end()
      context.save()
      context.beginPath()
      context.roundRect(0, 0, Math.max(stop, height), height, height / 2)
      context.clip()
      context.globalCompositeOperation = 'lighter'
      if (move.wave > 0.005) {
        const at = ((time * move.speed * 1.7) % (stop + WAVE_PX)) - WAVE_PX / 2
        const band = context.createLinearGradient(at - WAVE_PX / 2, 0, at + WAVE_PX / 2, 0)
        band.addColorStop(0, 'rgb(255 255 255 / 0)')
        band.addColorStop(0.5, `rgb(255 255 255 / ${move.wave})`)
        band.addColorStop(1, 'rgb(255 255 255 / 0)')
        context.fillStyle = band
        context.fillRect(0, 0, stop, height)
      }
      context.lineCap = 'round'
      for (const spark of sparks) {
        spark.x += move.speed * spark.pace * step
        if (spark.x > stop + 4) Object.assign(spark, spawn(false))
        const sway = Math.sin(time * (1.4 + now.heat * 0.5) + spark.phase) * (0.8 + now.heat * 0.4)
        const y = height * spark.lane + sway
        // Brightest mid-way: fades in at the start and out into the thumb.
        const along = Math.min(1, Math.max(0, spark.x / Math.max(stop, 1)))
        const flicker = 0.7 + 0.3 * Math.sin(time * (3 + now.heat * 3) + spark.phase * 3)
        const alpha = Math.max(0, move.glow * Math.sin(along * Math.PI) * flicker)
        const color = colors[spark.tint] || colors['--effort']
        const tail = move.tail * spark.pace
        context.globalAlpha = alpha
        if (tail > 1) {
          const streak = context.createLinearGradient(spark.x - tail, 0, spark.x, 0)
          streak.addColorStop(0, 'transparent')
          streak.addColorStop(1, color)
          context.strokeStyle = streak
          context.lineWidth = spark.size * 1.6
          context.beginPath()
          context.moveTo(spark.x - tail, y)
          context.lineTo(spark.x, y)
          context.stroke()
        }
        context.fillStyle = color
        context.beginPath()
        context.arc(spark.x, y, spark.size, 0, Math.PI * 2)
        context.fill()
        // A soft halo round each head.
        context.globalAlpha = alpha * 0.25
        context.beginPath()
        context.arc(spark.x, y, spark.size * 3, 0, Math.PI * 2)
        context.fill()
      }
      context.restore()
    }

    resize()
    const watcher = new ResizeObserver(() => {
      resize()
      if (still) draw(0, 0)
    })
    watcher.observe(element)
    if (still) {
      redraw.current = () => draw(0, 0)
      draw(0, 0)
      return () => {
        redraw.current = null
        watcher.disconnect()
      }
    }
    let frame = 0
    let last = performance.now()
    const tick = (time: number) => {
      // A long gap, as after the window was hidden, shouldn't fling every spark at once.
      const step = Math.min((time - last) / 1000, 0.05)
      last = time
      draw(time / 1000, step)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      watcher.disconnect()
    }
  }, [])
  return canvas
}
