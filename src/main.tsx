import { isStaging } from './services/BuildEnvironment'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import ShowTimerEntry from './ShowTimerEntry'

import './index.css'
import './App.css'

if (isStaging) document.title = 'ShowTimer 測試版'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isStaging && <div role="status" className="staging-banner">ShowTimer 測試版</div>}
    <ShowTimerEntry />
  </StrictMode>,
)
