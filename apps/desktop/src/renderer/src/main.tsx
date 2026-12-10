import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './app'
import { syncAgents } from './features/agents/store'
import { watchDaemonStatus } from './features/daemon/status'
import { syncTerminals } from './features/terminals/store'
import { syncThreads } from './features/threads/store'

const root = document.getElementById('root')
if (!root) throw new Error('index.html is missing #root')

watchDaemonStatus()
syncThreads()
syncAgents()
syncTerminals()
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
