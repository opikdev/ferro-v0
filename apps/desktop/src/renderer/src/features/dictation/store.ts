import type { Notice, SpeechModel } from '@ferro/protocol'
import { create } from 'zustand'

import { useDaemonStatus } from '@/features/daemon/status'
import { attempt } from '@/features/threads/store'

/** The speech model dictation runs on; `null` until ferrod answers. */
export const useSpeechModel = create<{ model: SpeechModel | null }>()(() => ({ model: null }))

/** Keeps the speech model's state in step with ferrod; returns a function that stops. */
export function syncSpeech(): () => void {
  const stopNotices = window.ferro.onNotice(receive)
  const stopStatus = useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') void attempt(refresh)
  })
  if (useDaemonStatus.getState().state === 'connected') void attempt(refresh)
  return () => {
    stopNotices()
    stopStatus()
  }
}

export function downloadSpeechModel(): void {
  void attempt(async () => set(await window.ferro.request('speech.download', null)))
}

export function removeSpeechModel(): void {
  void attempt(async () => set(await window.ferro.request('speech.remove', null)))
}

async function refresh(): Promise<void> {
  set(await window.ferro.request('speech.model', null))
}

function receive(notice: Notice): void {
  if (notice.method === 'speech.updated') set(notice.params)
}

function set(model: SpeechModel): void {
  useSpeechModel.setState({ model })
}
