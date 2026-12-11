// Runs on the audio thread: hands the microphone's samples to the page in pieces.

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

/** 50 ms at 16 kHz: often enough for a smooth level meter, few enough messages. */
const PIECE = 800

class Capture extends AudioWorkletProcessor {
  private piece = new Float32Array(PIECE)
  private filled = 0

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    let from = 0
    while (from < channel.length) {
      const taken = Math.min(PIECE - this.filled, channel.length - from)
      this.piece.set(channel.subarray(from, from + taken), this.filled)
      this.filled += taken
      from += taken
      if (this.filled === PIECE) {
        this.port.postMessage(this.piece, [this.piece.buffer])
        this.piece = new Float32Array(PIECE)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('ferro-capture', Capture)
