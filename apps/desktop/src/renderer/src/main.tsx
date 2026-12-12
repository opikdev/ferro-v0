import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { syncKeymap } from '@/features/commands/use-keymap'

import { App } from './app'
import { syncNamedAgents } from './features/agents/named'
import { syncAgents } from './features/agents/store'
import { registerAppCommands } from './features/commands/app-commands'
import { startEscape } from './features/commands/escape'
import { startKeymap } from './features/commands/registry'
import { watchDaemonStatus } from './features/daemon/status'
import { syncSpeech } from './features/dictation/store'
import { mountFileIcons } from './features/files/file-icon'
import { startNotifications } from './features/notifications/store'
import { syncProjects } from './features/projects/store'
import { syncSettings } from './features/settings/store'
import { syncNarrow } from './features/sidebar/store'
import { syncTasks } from './features/tasks/store'
import { syncTerminals } from './features/terminals/store'
import { syncThreads } from './features/threads/store'
import { syncUpdates } from './features/updates/store'
import { tellWhatsNew } from './features/updates/whats-new'
import { syncFullScreen, syncTitle } from './features/window/sync'

const root = document.getElementById('root')
if (!root) throw new Error('index.html is missing #root')

watchDaemonStatus()
syncThreads()
syncAgents()
syncNamedAgents()
syncProjects()
syncTerminals()
syncTasks()
syncSettings()
syncSpeech()
startNotifications()
syncUpdates()
tellWhatsNew().catch((error: unknown) => console.error("could not read what's new:", error))
registerAppCommands()
startKeymap()
syncKeymap()
startEscape()
syncFullScreen()
syncTitle()
syncNarrow()
mountFileIcons()
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
