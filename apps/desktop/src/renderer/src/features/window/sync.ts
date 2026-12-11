import { focusedTab } from '@/features/layout/layout'
import { useLayout } from '@/features/layout/store'
import { isDraft } from '@/features/layout/tabs'
import { useSettings } from '@/features/settings/store'
import { useThreads } from '@/features/threads/store'

const APP_NAME = 'Ferro'

/** Marks the page while the window is full screen, where the traffic lights are hidden. */
function showFullScreen(fullScreen: boolean): void {
  document.documentElement.toggleAttribute('data-full-screen', fullScreen)
}

export function syncFullScreen(): () => void {
  window.ferro
    .isFullScreen()
    .then(showFullScreen)
    .catch((error: unknown) => console.error('could not read full screen:', error))
  return window.ferro.onFullScreen(showFullScreen)
}

/** What the window is showing, for Mission Control, the Window menu and VoiceOver. */
export function windowTitle(view: {
  settings: boolean
  composing: boolean
  thread?: string | undefined
}): string {
  if (view.settings) return `Settings — ${APP_NAME}`
  if (view.composing) return `New thread — ${APP_NAME}`
  return view.thread ? `${view.thread} — ${APP_NAME}` : APP_NAME
}

function showTitle(): void {
  const { threads } = useThreads.getState()
  const layout = useLayout.getState()
  const tab = focusedTab(layout)
  document.title = windowTitle({
    settings: useSettings.getState().page !== null,
    composing: tab !== undefined && isDraft(tab),
    thread: threads.find((thread) => thread.id === layout.anchor)?.title,
  })
}

export function syncTitle(): () => void {
  showTitle()
  const stopThreads = useThreads.subscribe(showTitle)
  const stopSettings = useSettings.subscribe(showTitle)
  const stopLayout = useLayout.subscribe(showTitle)
  return () => {
    stopThreads()
    stopSettings()
    stopLayout()
  }
}
