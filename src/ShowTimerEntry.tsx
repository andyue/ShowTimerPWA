import { useSyncExternalStore } from 'react'
import App from './App'
import LanLanding from './pages/LanLanding'
import ViewerPage from './pages/ViewerPage'
import ConnectionsProvider from './stores/ConnectionsProvider'
import { ShowTimerProvider } from './stores/ShowTimerStore'

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export default function ShowTimerEntry() {
  const hash = useSyncExternalStore(subscribeToHash, () => location.hash)
  const isViewer = new URLSearchParams(hash.slice(1)).has('watch')

  if (isViewer) return <ViewerPage key={hash} />
  if (!window.isSecureContext) return <LanLanding />
  return <ShowTimerProvider>
    <ConnectionsProvider><App /></ConnectionsProvider>
  </ShowTimerProvider>
}
