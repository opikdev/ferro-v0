import workletUrl from './capture-worklet.ts?worker&url'

/** The rate the speech model hears; the browser resamples the microphone to it. */
const SAMPLE_RATE = 16_000
const PROCESSOR = 'ferro-capture'

export interface Capture {
  stop: () => void
}

/**
 * Listens to the microphone, handing over its samples every 50 ms. Rejects when the user
 * or macOS refuses the microphone.
 */
export async function startCapture(onSamples: (samples: Float32Array) => void): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })
  const context = new AudioContext({ sampleRate: SAMPLE_RATE })
  try {
    await context.audioWorklet.addModule(workletUrl)
  } catch (error) {
    stopTracks(stream)
    void context.close()
    throw error
  }
  const source = context.createMediaStreamSource(stream)
  // No outputs: the node is drawn on for its input alone, and plays nothing.
  const node = new AudioWorkletNode(context, PROCESSOR, { numberOfOutputs: 0 })
  const receive = (event: MessageEvent<Float32Array>) => onSamples(event.data)
  node.port.addEventListener('message', receive)
  node.port.start()
  source.connect(node)
  let stopped = false
  return {
    // Finishing stops the microphone, then ending the dictation stops it again.
    stop: () => {
      if (stopped) return
      stopped = true
      node.port.removeEventListener('message', receive)
      source.disconnect()
      stopTracks(stream)
      void context.close()
    },
  }
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}

/** How loud `samples` are, from 0 for silence to 1 for a raised voice close by. */
export function loudness(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const decibels = 10 * Math.log10(sum / samples.length || Number.MIN_VALUE)
  return Math.min(1, Math.max(0, (decibels - QUIET_DB) / (LOUD_DB - QUIET_DB)))
}

/** Room noise sits below this; a voice at the desk comes in around -30 dB. */
const QUIET_DB = -60
const LOUD_DB = -15

/** Samples as the daemon takes them: 16-bit little-endian, base64-encoded. */
export function encodePcm(samples: Float32Array): string {
  const pcm = new Int16Array(samples.length)
  for (const [index, sample] of samples.entries()) {
    const clamped = Math.max(-1, Math.min(1, sample))
    pcm[index] = Math.round(clamped * 0x7fff)
  }
  const bytes = new Uint8Array(pcm.buffer)
  let binary = ''
  for (let from = 0; from < bytes.length; from += BINARY_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(from, from + BINARY_CHUNK))
  }
  return btoa(binary)
}

/** `fromCharCode` takes its bytes as arguments, so they go in pieces under the argument limit. */
const BINARY_CHUNK = 0x8000
