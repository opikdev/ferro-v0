import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useEscape } from '@/features/commands/escape'
import { showError } from '@/features/notices/show'
import { attempt } from '@/features/threads/store'

import { type Capture, encodePcm, loudness, startCapture } from './capture'

/** `starting`: the microphone is on and the model loading; what's said meanwhile still counts. */
export type DictationPhase = 'idle' | 'starting' | 'listening' | 'finishing'

/** Bars in the level meter, newest last. */
const LEVELS = 16
const SILENT: readonly number[] = Array.from({ length: LEVELS }, () => 0)

interface Session {
  capture: Capture | null
  /** Heard but not yet sent: the daemon takes one piece at a time, in order. */
  queue: Float32Array[]
  /** Every send so far, one after another; a send takes all that waits when its turn comes. */
  sent: Promise<void>
  /** A send is waiting its turn, and will take what's queued now. */
  scheduled: boolean
  /** Resolves `false` when the daemon couldn't start, which it has already said. */
  started: Promise<boolean>
  cancelled: boolean
}

export interface Dictation {
  phase: DictationPhase
  /** How loud each of the last moments was, 0 to 1, newest last. */
  levels: readonly number[]
  start: () => Promise<void>
  /** Stops listening and returns the text, read again in full; `null` when that failed. */
  finish: () => Promise<string | null>
  /** Stops listening and forgets what was heard. */
  cancel: () => void
}

interface Handlers {
  /** All the text heard so far, each time it grows. */
  onHeard: (text: string) => void
  /** The dictation ended without text: Esc, or the microphone or model failed. */
  onCancel: () => void
}

/** The microphone turned into text by ferrod. */
export function useDictation(handlers: Handlers): Dictation {
  const [phase, setPhase] = useState<DictationPhase>('idle')
  const [levels, setLevels] = useState(SILENT)
  const session = useRef<Session | null>(null)
  const latest = useRef(handlers)
  useLayoutEffect(() => {
    latest.current = handlers
  })

  const end = (current: Session) => {
    current.capture?.stop()
    if (session.current !== current) return
    session.current = null
    setPhase('idle')
    setLevels(SILENT)
  }

  const cancel = () => {
    const current = session.current
    if (!current) return
    current.cancelled = true
    end(current)
    latest.current.onCancel()
    void attempt(() => window.ferro.request('dictation.cancel', null))
  }

  /** Sends all that's queued, once the sends before it are done. */
  const send = async (current: Session) => {
    current.scheduled = false
    const samples = join(current.queue.splice(0))
    if (current.cancelled || !(await current.started)) return
    try {
      const { text } = await window.ferro.request('dictation.feed', { pcm: encodePcm(samples) })
      if (!current.cancelled) latest.current.onHeard(text)
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
      cancel()
    }
  }

  const pump = (current: Session) => {
    if (current.scheduled || current.queue.length === 0) return
    current.scheduled = true
    current.sent = current.sent.then(() => send(current))
  }

  const start = async () => {
    if (session.current) return
    const current: Session = {
      capture: null,
      queue: [],
      sent: Promise.resolve(),
      scheduled: false,
      started: attempt(() => window.ferro.request('dictation.start', null)).then(
        (started) => started !== undefined,
      ),
      cancelled: false,
    }
    session.current = current
    setPhase('starting')
    try {
      current.capture = await startCapture((samples) => {
        if (current.cancelled) return
        current.queue.push(samples)
        setLevels((previous) => [...previous.slice(1), loudness(samples)])
        pump(current)
      })
    } catch {
      showError(
        "Ferro can't hear your microphone",
        'Allow Ferro in System Settings › Privacy & Security › Microphone, then try again.',
      )
      cancel()
      return
    }
    if (!(await current.started)) {
      cancel()
      return
    }
    if (session.current === current) setPhase('listening')
  }

  const finish = async (): Promise<string | null> => {
    const current = session.current
    if (!current) return null
    setPhase('finishing')
    current.capture?.stop()
    pump(current)
    await current.sent
    if (current.cancelled || !(await current.started)) {
      end(current)
      return null
    }
    const result = await attempt(() => window.ferro.request('dictation.finish', null))
    end(current)
    return result?.text ?? null
  }

  useEscape(cancel, phase !== 'idle')
  // Leaving the view lets go of the microphone and forgets what was heard.
  useEffect(
    () => () => {
      const current = session.current
      if (!current) return
      current.cancelled = true
      current.capture?.stop()
      void attempt(() => window.ferro.request('dictation.cancel', null))
    },
    [],
  )

  return { phase, levels, start, finish, cancel }
}

function join(pieces: readonly Float32Array[]): Float32Array {
  const joined = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0))
  let at = 0
  for (const piece of pieces) {
    joined.set(piece, at)
    at += piece.length
  }
  return joined
}
