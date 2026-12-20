import { useSyncExternalStore } from 'react'
import App from './App'
import ClientJoinPage from './pages/ClientJoinPage'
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

  const isClient = document.documentElement.hasAttribute('data-showtimer-client')
  if (isViewer) return <ViewerPage key={hash} client={isClient} />
  if (isClient) return <ClientJoinPage />
  if (!window.isSecureContext) return import.meta.env.MODE === 'lan'
    ? <LanLanding />
    : <main>Please open ShowTimer over HTTPS.</main>
  return <ShowTimerProvider>
    <ConnectionsProvider><App /></ConnectionsProvider>
  </ShowTimerProvider>
}
