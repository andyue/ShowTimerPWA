import { createContext, useContext } from 'react'
import type { AttentionTarget } from '../services/Attention'
import type { HandoffPreview } from '../services/BroadcastHandoff'
import type { BroadcastRoom } from '../services/Broadcast'

export interface Connections {
  room: BroadcastRoom | null
  broadcastStatus: string
  canSendAttention: boolean
  attentionStatus: string
  sendAttention: (target: AttentionTarget, cueMarkId?: string) => void
  startBroadcast: (url: string, key: string, viewerBaseUrl?: string) => void
  canResumeBroadcast: boolean
  resumeBroadcast: () => void
  stopBroadcast: () => void
  handoffAvailable: boolean
  handoffBusy: boolean
  handoffConfirming: boolean
  handoffCode: { code: string; expiresAt: number } | null
  handoffPreview: HandoffPreview | null
  createHandoff: () => void
  cancelHandoff: () => void
  previewHandoff: (url: string, invitation: string) => void
  confirmHandoff: () => void
  oscStatus: string
  connectOsc: (url: string, token: string) => void
  disconnectOsc: () => void
}
export const ConnectionsContext = createContext<Connections | null>(null)
export function useConnections() {
  const value = useContext(ConnectionsContext)
  if (!value) throw new Error('ConnectionsProvider missing')
  return value
}
