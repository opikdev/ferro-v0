import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './app'
import { watchDaemonStatus } from './features/daemon/status'

const root = document.getElementById('root')
if (!root) throw new Error('index.html is missing #root')

watchDaemonStatus()
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
